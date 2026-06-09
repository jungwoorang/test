const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { exec } = require('child_process');

const PORT = parseInt(process.env.PORT || '3000', 10);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');

// 기본 설정
const DEFAULT_SETTINGS = {
  period: '5y',
  sectors: [
    { name: '반도체', ticker: '091160.KS' },
    { name: '2차전지', ticker: '305540.KS' },
    { name: '바이오/헬스케어', ticker: '227540.KS' },
    { name: '자동차(경기소비재)', ticker: '091180.KS' },
    { name: '엔터/게임/인터넷(커뮤니케이션)', ticker: '228790.KS' },
    { name: '조선/방산/기계(산업재)', ticker: '228800.KS' },
    { name: '금융(은행/보험)', ticker: '139270.KS' },
    { name: '철강/화학(소재)', ticker: '139250.KS' }
  ]
};

// 설정 로드 함수
function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const content = fs.readFileSync(SETTINGS_FILE, 'utf-8');
      return JSON.parse(content);
    }
  } catch (err) {
    console.error('설정 파일을 불러오는 중 오류 발생, 기본값 사용:', err.message);
  }
  return DEFAULT_SETTINGS;
}

// 설정 저장 함수
function saveSettings(settings) {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('설정 저장 중 오류 발생:', err.message);
    return false;
  }
}

// Yahoo Finance API를 통해 주가 이력 데이터를 가져오는 헬퍼 함수
function fetchYahooData(ticker, period) {
  return new Promise((resolve, reject) => {
    // interval은 월별(1mo) 고정
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?range=${period}&interval=1mo`;
    
    // SSL 인증서 오류 무시 설정이 되었더라도 https 에이전트 설정 추가
    const agent = new https.Agent({
      rejectUnauthorized: false
    });

    const options = {
      agent,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json'
      }
    };

    https.get(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP Error ${res.statusCode} for ticker ${ticker}`));
          return;
        }
        try {
          const parsed = JSON.parse(data);
          resolve(parsed);
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', (err) => {
      reject(err);
    });
  });
}

// 분석 연산 함수
async function analyzeData(settings) {
  const { sectors, period } = settings;
  const results = {
    sectors: sectors,
    period: period,
    heatmap: {},
    ranks: {},
    cumulative: {},
    history: {},
    errors: []
  };

  const allSectorData = [];

  // 각 섹터별 데이터 패치 및 월별 수익률 계산
  for (const sector of sectors) {
    try {
      const raw = await fetchYahooData(sector.ticker, period);
      // Yahoo Finance API Rate Limit 및 차단 방지를 위한 짧은 딜레이 추가
      await new Promise(resolve => setTimeout(resolve, 150));
      
      const chartResult = raw.chart && raw.chart.result && raw.chart.result[0];
      if (!chartResult) {
        throw new Error('차트 결과가 존재하지 않습니다.');
      }

      const timestamps = chartResult.timestamp || [];
      const quotes = chartResult.indicators.quote[0].close || [];
      
      const dataPoints = [];
      for (let i = 0; i < timestamps.length; i++) {
        if (timestamps[i] != null && quotes[i] != null) {
          dataPoints.push({
            date: new Date(timestamps[i] * 1000),
            close: quotes[i]
          });
        }
      }

      // 날짜순 정렬
      dataPoints.sort((a, b) => a.date - b.date);

      if (dataPoints.length < 2) {
        throw new Error('수익률 분석을 위한 데이터 포인트가 부족합니다.');
      }

      // 월별 수익률 계산
      const monthlyReturns = [];
      for (let i = 1; i < dataPoints.length; i++) {
        const prev = dataPoints[i - 1].close;
        const curr = dataPoints[i].close;
        if (prev > 0) {
          const pct = ((curr - prev) / prev) * 100;
          const date = dataPoints[i].date;
          monthlyReturns.push({
            year: date.getFullYear(),
            month: date.getMonth() + 1, // 1~12
            value: pct
          });
        }
      }

      // 누적 수익률 계산
      const baseClose = dataPoints[0].close;
      const cumulative = dataPoints.map(dp => ({
        date: dp.date.toISOString().split('T')[0],
        value: ((dp.close - baseClose) / baseClose) * 100
      }));

      results.cumulative[sector.name] = cumulative;
      results.history[sector.name] = monthlyReturns;

      // 월별(1~12) 평균 수익률 계산
      const monthlyAverages = Array(12).fill(0).map((_, idx) => {
        const month = idx + 1;
        const filterVals = monthlyReturns.filter(mr => mr.month === month).map(mr => mr.value);
        if (filterVals.length === 0) return 0;
        const sum = filterVals.reduce((acc, val) => acc + val, 0);
        return sum / filterVals.length;
      });

      results.heatmap[sector.name] = monthlyAverages;

    } catch (err) {
      console.error(`에러 발생 [${sector.name} / ${sector.ticker}]:`, err.message);
      results.errors.push({ sectorName: sector.name, error: err.message });
      // 에러 시 0으로 채움
      results.heatmap[sector.name] = Array(12).fill(0);
      results.cumulative[sector.name] = [];
      results.history[sector.name] = [];
    }
  }

  // 월별 순위 계산 (1월부터 12월까지 각 열에 대해 순위 계산)
  const activeSectors = sectors.filter(s => !results.errors.some(e => e.sectorName === s.name));
  
  // 모든 섹터에 대해 rank 배열 초기화 (기본값 1)
  sectors.forEach(s => {
    results.ranks[s.name] = Array(12).fill(1);
  });

  for (let m = 0; m < 12; m++) {
    // 에러가 없는 정상 섹터들의 해당 월 평균 수익률 리스트 수집
    const averages = activeSectors.map(s => ({
      name: s.name,
      avg: results.heatmap[s.name][m]
    }));

    // 수익률 기준 내림차순 정렬 (높을수록 1등)
    averages.sort((a, b) => b.avg - a.avg);

    // Pandas rank(method='min', ascending=False) 모사
    let currentRank = 1;
    for (let i = 0; i < averages.length; i++) {
      if (i > 0 && averages[i].avg < averages[i - 1].avg) {
        currentRank = i + 1;
      }
      results.ranks[averages[i].name][m] = currentRank;
    }

    // 에러 발생한 섹터는 순위를 k+1위 등으로 채움
    results.errors.forEach(e => {
      results.ranks[e.sectorName][m] = activeSectors.length + 1;
    });
  }

  return results;
}

// HTTP 서버 핸들러
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;

  // CORS 헤더 설정
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // API 엔드포인트: 데이터 조회
  if (url.pathname === '/api/data' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    try {
      const settings = loadSettings();
      const data = await analyzeData(settings);
      res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // API 엔드포인트: 설정 업데이트
  if (url.pathname === '/api/settings' && method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const newSettings = JSON.parse(body);
        if (!newSettings.period || !Array.isArray(newSettings.sectors)) {
          throw new Error('올바르지 않은 설정 형식입니다.');
        }
        const success = saveSettings(newSettings);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success, settings: newSettings }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // 정적 파일 서버 서빙
  let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
  
  // 외부 디렉토리 접근 차단 보안 처리
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Access Denied');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon'
  };

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>404 Not Found</h1><p>요청하신 파일을 찾을 수 없습니다.</p>');
      return;
    }

    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  });
});

// 서버 바인딩 및 구동
let port = PORT;

function startServer(p) {
  server.listen(p);
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`포트 ${port}번이 이미 사용 중입니다. 다른 포트(${port + 1})로 재시도합니다...`);
    port++;
    startServer(port);
  } else {
    console.error('서버 실행 중 오류가 발생했습니다:', e);
    process.exit(1);
  }
});

server.on('listening', () => {
  console.log(`===================================================`);
  console.log(` 산업 섹터 분석 대시보드 서버가 가동되었습니다.`);
  console.log(` 서버 주소: http://localhost:${port}`);
  console.log(`===================================================`);

  // 브라우저 자동 실행 (배포 환경이 아닌 경우에만)
  if (process.env.NODE_ENV !== 'production') {
    const url = `http://localhost:${port}`;
    if (process.platform === 'win32') {
      exec(`start ${url}`, (err) => {});
    } else if (process.platform === 'darwin') {
      exec(`open ${url}`, (err) => {});
    } else {
      exec(`xdg-open ${url}`, (err) => {});
    }
  }
});

startServer(port);
