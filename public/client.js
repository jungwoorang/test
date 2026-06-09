// 글로벌 상태 관리
let apiData = null;
let currentChart = null;
let selectedCellInfo = null; // { sector, monthIndex }

// 섹터별 고유 라인 색상 매핑
const SECTOR_COLORS = [
  '#6366F1', // Indigo
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EC4899', // Pink
  '#06B6D4', // Cyan
  '#A855F7', // Purple
  '#3B82F6', // Blue
  '#EF4444'  // Red
];

// Hex 컬러를 Rgba로 변환하는 헬퍼 함수 (반투명 배경/보더 적용용)
function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// 페이지가 로드되면 초기 데이터 패치 및 이벤트 바인딩
document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

// 앱 초기화
async function initApp() {
  bindEvents();
  await fetchData();
}

// 이벤트 핸들러 바인딩
function bindEvents() {
  // 새로고침 버튼
  document.getElementById('btn-refresh').addEventListener('click', fetchData);
  
  // 기간 변경 셀렉트박스
  document.getElementById('period-select').addEventListener('change', async (e) => {
    if (!apiData) return;
    showLoader();
    try {
      const updatedSettings = {
        period: e.target.value,
        sectors: apiData.sectors
      };
      await saveSettings(updatedSettings);
      await fetchData();
    } catch (err) {
      alert('설정 변경에 실패했습니다: ' + err.message);
      hideLoader();
    }
  });

  // 섹터 관리 모달 제어
  const modal = document.getElementById('sectors-modal');
  const btnEditSectors = document.getElementById('btn-edit-sectors');
  const btnCloseModal = document.getElementById('btn-close-modal');
  const btnCancelModal = document.getElementById('btn-cancel-modal');
  const btnSaveSectors = document.getElementById('btn-save-sectors');
  const btnResetDefault = document.getElementById('btn-reset-default');
  const btnAddSector = document.getElementById('btn-add-sector');

  btnEditSectors.addEventListener('click', () => {
    renderModalSectors();
    modal.style.display = 'flex';
  });

  const closeModal = () => { modal.style.display = 'none'; };
  btnCloseModal.addEventListener('click', closeModal);
  btnCancelModal.addEventListener('click', closeModal);

  btnSaveSectors.addEventListener('click', async () => {
    const sectors = [];
    const rows = document.querySelectorAll('#modal-sectors-list tr');
    rows.forEach(row => {
      const nameInput = row.querySelector('.sector-name-input');
      const tickerInput = row.querySelector('.sector-ticker-input');
      if (nameInput && tickerInput && nameInput.value.trim() && tickerInput.value.trim()) {
        sectors.push({
          name: nameInput.value.trim(),
          ticker: tickerInput.value.trim()
        });
      }
    });

    if (sectors.length === 0) {
      alert('최소한 하나 이상의 섹터가 등록되어야 합니다.');
      return;
    }

    showLoader();
    try {
      const updatedSettings = {
        period: document.getElementById('period-select').value,
        sectors: sectors
      };
      await saveSettings(updatedSettings);
      closeModal();
      await fetchData();
    } catch (err) {
      alert('설정 저장 중 오류 발생: ' + err.message);
      hideLoader();
    }
  });

  btnResetDefault.addEventListener('click', () => {
    if (confirm('모든 섹터와 티커 설정을 기본값으로 복원하시겠습니까?')) {
      const defaultSectors = [
        { name: '반도체', ticker: '091160.KS' },
        { name: '2차전지', ticker: '305540.KS' },
        { name: '바이오/헬스케어', ticker: '227540.KS' },
        { name: '자동차(경기소비재)', ticker: '091180.KS' },
        { name: '엔터/게임/인터넷(커뮤니케이션)', ticker: '228790.KS' },
        { name: '조선/방산/기계(산업재)', ticker: '228800.KS' },
        { name: '금융(은행/보험)', ticker: '139270.KS' },
        { name: '철강/화학(소재)', ticker: '139250.KS' }
      ];
      renderModalSectors(defaultSectors);
    }
  });

  btnAddSector.addEventListener('click', () => {
    const nameInput = document.getElementById('new-sector-name');
    const tickerInput = document.getElementById('new-sector-ticker');
    const name = nameInput.value.trim();
    const ticker = tickerInput.value.trim();

    if (!name || !ticker) {
      alert('섹터 명칭과 야후 티커 기호를 모두 입력해 주세요.');
      return;
    }

    addSectorRowToModal(name, ticker);
    nameInput.value = '';
    tickerInput.value = '';
  });

  // 상세 분석 창 닫기 버튼
  document.getElementById('btn-close-detail').addEventListener('click', () => {
    document.getElementById('detail-panel').style.display = 'none';
    const activeCell = document.querySelector('.heatmap-cell.selected');
    if (activeCell) activeCell.classList.remove('selected');
    selectedCellInfo = null;
  });

  // CSV 내보내기 버튼
  document.getElementById('btn-export-csv').addEventListener('click', exportToCSV);
}

// 로더 제어
function showLoader() {
  document.getElementById('loading-overlay').classList.add('active');
}

function hideLoader() {
  document.getElementById('loading-overlay').classList.remove('active');
}

// 설정 파일 저장 API 호출
async function saveSettings(settings) {
  const res = await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || '설정 저장 에러');
  }
}

// API 서버로부터 데이터 로드
async function fetchData() {
  showLoader();
  try {
    const res = await fetch('/api/data');
    if (!res.ok) throw new Error('서버 에러가 발생했습니다.');
    
    apiData = await res.json();
    
    // 분석 기간 셀렉트박스 값 동기화
    document.getElementById('period-select').value = apiData.period;
    
    // 화면 데이터 렌더링
    renderHeatmap();
    renderLegend();
    renderSummaryMetrics();
    renderChart();
    renderRawTable();
    
    // 만약 기존에 디테일 뷰어가 열려있었다면 다시 렌더링
    if (selectedCellInfo && selectedCellInfo.year) {
      showDetailView(selectedCellInfo.sector, selectedCellInfo.year, selectedCellInfo.month);
    } else {
      document.getElementById('detail-panel').style.display = 'none';
      selectedCellInfo = null;
    }

  } catch (err) {
    console.error(err);
    alert('데이터 분석에 실패했습니다. 인터넷 연결이나 티커 코드가 올바른지 확인해 주세요.');
  } finally {
    hideLoader();
  }
}

// 최근 24개월 타임라인 정보를 추출하는 헬퍼 함수
function getLast24MonthsTimeline() {
  const sectors = apiData.sectors;
  const history = apiData.history;

  // 모든 섹터의 역사 데이터에서 유니크한 YYYY-MM 조합 수집
  const allMonthsSet = new Set();
  sectors.forEach(s => {
    const hist = history[s.name] || [];
    hist.forEach(h => {
      const year = h.year;
      const month = String(h.month).padStart(2, '0');
      allMonthsSet.add(`${year}-${month}`);
    });
  });

  // 날짜 기준 순서 정렬
  const sortedMonths = Array.from(allMonthsSet).sort();

  // 최근 24개월 선택
  const last24 = sortedMonths.slice(-24);

  // 파싱된 타임라인 모델 리스트 반환
  return last24.map(ym => {
    const [year, month] = ym.split('-');
    return {
      key: ym,
      year: parseInt(year, 10),
      month: parseInt(month, 10),
      label: `${year.slice(-2)}. ${parseInt(month, 10)}월`
    };
  });
}

// 24개월 캘린더 히트맵 그리드 렌더링
function renderHeatmap() {
  const grid = document.getElementById('heatmap-grid');
  grid.innerHTML = ''; // 초기화

  const timeline = getLast24MonthsTimeline(); // 최근 24개월 모델
  const sectors = apiData.sectors;
  const history = apiData.history;
  const numSectors = sectors.length;

  // 그리드 컬럼 정의 동적 적용 (1열 순위 80px, 나머지 월은 90px minmax)
  grid.style.gridTemplateColumns = `80px repeat(${timeline.length}, minmax(90px, 1fr))`;
  grid.style.minWidth = `${80 + timeline.length * 95}px`;

  // 1. 헤더행 생성 (첫 열 '순위', 그 후 24개 월 라벨)
  const headerEmpty = document.createElement('div');
  headerEmpty.className = 'heatmap-header-cell sector-title';
  headerEmpty.innerText = '순위';
  grid.appendChild(headerEmpty);

  timeline.forEach(m => {
    const headerCell = document.createElement('div');
    headerCell.className = 'heatmap-header-cell';
    headerCell.innerText = m.label;
    grid.appendChild(headerCell);
  });

  // 2. 각 월(열)별 정렬된 섹터 리스트 구성
  const sortedSectorsByTimelineMonth = [];
  
  timeline.forEach(tMonth => {
    const monthList = sectors.map(s => {
      const hist = history[s.name] || [];
      const match = hist.find(h => h.year === tMonth.year && h.month === tMonth.month);
      const val = match ? match.value : 0;
      return {
        name: s.name,
        ticker: s.ticker,
        avg: val, // 특정 개별 연도/월의 수익률
        year: tMonth.year,
        month: tMonth.month
      };
    });

    // 해당 월의 수익률 내림차순 정렬 (높은 수익률이 1등)
    monthList.sort((a, b) => b.avg - a.avg);

    // 실제 순위 값 매핑 (동점자 지원을 위해 rank 값 연산)
    let currentRank = 1;
    for (let i = 0; i < monthList.length; i++) {
      if (i > 0 && monthList[i].avg < monthList[i - 1].avg) {
        currentRank = i + 1;
      }
      monthList[i].rank = currentRank;
    }
    sortedSectorsByTimelineMonth.push(monthList);
  });

  // 3. 순위(행)별 데이터 채우기 (0 ~ numSectors-1)
  for (let r = 0; r < numSectors; r++) {
    // 3-1. 첫 번째 열: 순위 라벨 (1위, 2위...)
    const rankLabelCell = document.createElement('div');
    rankLabelCell.className = 'heatmap-label-cell';
    rankLabelCell.style.justifyContent = 'center';
    rankLabelCell.style.fontWeight = '800';
    rankLabelCell.style.color = 'var(--text-muted)';
    rankLabelCell.innerText = `${r + 1}위`;
    grid.appendChild(rankLabelCell);

    // 3-2. 24개 월별 셀 생성
    for (let m = 0; m < timeline.length; m++) {
      const sortedList = sortedSectorsByTimelineMonth[m];
      const item = sortedList[r];

      if (!item) {
        const emptyCell = document.createElement('div');
        emptyCell.className = 'heatmap-cell';
        grid.appendChild(emptyCell);
        continue;
      }

      const cell = document.createElement('div');
      cell.className = 'heatmap-cell';
      
      // 섹터별 고유 색상 매핑
      const sectorIndex = sectors.findIndex(s => s.name === item.name);
      const baseColor = SECTOR_COLORS[sectorIndex !== -1 ? sectorIndex % SECTOR_COLORS.length : 0];
      cell.style.backgroundColor = hexToRgba(baseColor, 0.25);
      cell.style.border = `1px solid ${hexToRgba(baseColor, 0.75)}`;
      cell.style.color = '#FFFFFF';
      
      cell.dataset.sector = item.name;
      cell.dataset.year = item.year;
      cell.dataset.month = item.month;

      const formattedReturn = (item.avg >= 0 ? '+' : '') + item.avg.toFixed(2) + '%';
      cell.innerHTML = `
        <span class="rank-val" style="font-size: 11px; font-weight: 700; margin-bottom: 2px; text-align: center; line-height: 1.2;">${item.name}</span>
        <span class="return-val" style="font-size: 10px; font-weight: 500;">${formattedReturn}</span>
      `;

      // 선택 상태 유지 (년도와 월을 함께 체크)
      if (selectedCellInfo && selectedCellInfo.sector === item.name && selectedCellInfo.year === item.year && selectedCellInfo.month === item.month) {
        cell.classList.add('selected');
      }

      // 클릭 이벤트
      cell.addEventListener('click', () => {
        document.querySelectorAll('.heatmap-cell').forEach(c => c.classList.remove('selected'));
        cell.classList.add('selected');
        
        selectedCellInfo = { sector: item.name, year: item.year, month: item.month };
        showDetailView(item.name, item.year, item.month);
      });

      grid.appendChild(cell);
    }
  }
}

// 범례 영역 렌더링 (섹터별 고유 색상 매칭)
function renderLegend() {
  const container = document.getElementById('legend-container');
  if (!container) return;

  container.innerHTML = `
    <span class="legend-title" style="display: block; margin-bottom: 12px; font-size: 11px; font-weight: 700; color: var(--text-main); text-transform: uppercase; letter-spacing: 0.5px;">
      <i class="fa-solid fa-tags"></i> 섹터별 고유 색상
    </span>
    <div class="sector-legend-list" style="display: grid; grid-template-columns: 1fr; gap: 8px;">
    </div>
  `;

  const listDiv = container.querySelector('.sector-legend-list');
  const sectors = apiData.sectors;

  sectors.forEach((sector, index) => {
    const color = SECTOR_COLORS[index % SECTOR_COLORS.length];
    
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.style.display = 'flex';
    item.style.alignItems = 'center';
    item.style.gap = '8px';
    item.style.fontSize = '12px';
    item.style.color = 'var(--text-muted)';
    
    item.innerHTML = `
      <span style="width: 12px; height: 12px; border-radius: 3px; background-color: ${hexToRgba(color, 0.25)}; border: 1px solid ${hexToRgba(color, 0.75)}; display: inline-block;"></span>
      <span>${sector.name}</span>
    `;
    listDiv.appendChild(item);
  });
}

// 상단 통계 요약 카드 렌더링
function renderSummaryMetrics() {
  const sectors = apiData.sectors;
  const history = apiData.history;
  const timeline = getLast24MonthsTimeline(); // 최근 24개월

  let maxAvg = -Infinity;
  let maxDetail = null; // { sector, dateLabel, val }
  let minAvg = Infinity;
  let minDetail = null; // { sector, dateLabel, val }

  // 1등 카운트 맵
  const firstRankCount = {};
  sectors.forEach(s => { firstRankCount[s.name] = 0; });

  timeline.forEach(tMonth => {
    // 해당 월에 대한 모든 섹터의 수익률 수집
    const monthList = sectors.map(s => {
      const hist = history[s.name] || [];
      const match = hist.find(h => h.year === tMonth.year && h.month === tMonth.month);
      return {
        name: s.name,
        val: match ? match.value : -Infinity
      };
    });

    // 정렬
    monthList.sort((a, b) => b.val - a.val);

    // 최고/최저 성과 월 계산
    monthList.forEach(item => {
      if (item.val === -Infinity) return;
      if (item.val > maxAvg) {
        maxAvg = item.val;
        maxDetail = { sector: item.name, dateLabel: tMonth.label, value: item.val };
      }
      if (item.val < minAvg) {
        minAvg = item.val;
        minDetail = { sector: item.name, dateLabel: tMonth.label, value: item.val };
      }
    });

    // 1등 카운팅
    if (monthList.length > 0 && monthList[0].val !== -Infinity) {
      const winner = monthList[0].name;
      firstRankCount[winner] = (firstRankCount[winner] || 0) + 1;
    }
  });

  // 1. 최고 평균 수익률 월 카드 업데이트
  if (maxDetail) {
    document.getElementById('metric-top-performance').innerText = `${maxDetail.sector} (${maxDetail.dateLabel})`;
    document.getElementById('metric-top-sub').innerText = `수익률: +${maxDetail.value.toFixed(2)}%`;
  }

  // 2. 최저 평균 수익률 월 카드 업데이트
  if (minDetail) {
    document.getElementById('metric-worst-performance').innerText = `${minDetail.sector} (${minDetail.dateLabel})`;
    document.getElementById('metric-worst-sub').innerText = `수익률: ${minDetail.value.toFixed(2)}%`;
  }

  // 3. 1등을 가장 많이 차지한 섹터 (계절성 대장 섹터)
  let bestSector = '-';
  let bestCount = -1;
  for (const [name, count] of Object.entries(firstRankCount)) {
    if (count > bestCount) {
      bestCount = count;
      bestSector = name;
    }
  }

  if (bestCount > 0) {
    document.getElementById('metric-star-sector').innerText = bestSector;
    document.getElementById('metric-star-sub').innerText = `최근 24개월 중 1위 차지 횟수: ${bestCount}회`;
  } else {
    document.getElementById('metric-star-sector').innerText = '데이터 없음';
    document.getElementById('metric-star-sub').innerText = '-';
  }
}

// 누적 수익률 라인 차트 그리기 (Chart.js)
function renderChart() {
  const ctx = document.getElementById('cumulative-chart').getContext('2d');
  
  if (currentChart) {
    currentChart.destroy();
  }

  const cumulativeData = apiData.cumulative;
  const sectors = apiData.sectors;

  const datasets = sectors.map((sector, index) => {
    const rawSeries = cumulativeData[sector.name] || [];
    const color = SECTOR_COLORS[index % SECTOR_COLORS.length];
    
    return {
      label: sector.name,
      data: rawSeries.map(pt => ({ x: pt.date, y: pt.value })),
      borderColor: color,
      backgroundColor: color + '1A',
      borderWidth: 2,
      pointRadius: 1,
      pointHoverRadius: 4,
      tension: 0.1,
      fill: false
    };
  });

  currentChart = new Chart(ctx, {
    type: 'line',
    data: {
      datasets: datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: {
            color: '#94A3B8',
            font: { family: 'Outfit', size: 12 }
          }
        },
        tooltip: {
          backgroundColor: '#0F172A',
          titleColor: '#FFFFFF',
          bodyColor: '#E2E8F0',
          borderColor: 'rgba(255,255,255,0.1)',
          borderWidth: 1,
          font: { family: 'Inter' },
          callbacks: {
            label: function(context) {
              const label = context.dataset.label || '';
              const value = context.parsed.y.toFixed(2);
              return `${label}: ${value >= 0 ? '+' : ''}${value}%`;
            }
          }
        }
      },
      scales: {
        x: {
          type: 'time',
          time: {
            parser: 'yyyy-MM-dd',
            tooltipFormat: 'yyyy년 MM월',
            unit: 'month',
            displayFormats: {
              month: 'yy년 MM월'
            }
          },
          grid: {
            color: 'rgba(255, 255, 255, 0.05)',
            borderColor: 'rgba(255, 255, 255, 0.05)'
          },
          ticks: {
            color: '#94A3B8',
            font: { size: 10 }
          }
        },
        y: {
          grid: {
            color: 'rgba(255, 255, 255, 0.05)',
            borderColor: 'rgba(255, 255, 255, 0.05)'
          },
          ticks: {
            color: '#94A3B8',
            font: { size: 10 },
            callback: function(value) {
              return (value >= 0 ? '+' : '') + value + '%';
            }
          }
        }
      }
    }
  });
}

// 하단 원본 데이터 통계 테이블 서빙
function renderRawTable() {
  const timeline = getLast24MonthsTimeline();
  const headerTr = document.getElementById('table-header');
  
  // 헤더행 컬럼 24개월 타임라인으로 동적 갱신
  headerTr.innerHTML = '<th>산업 섹터</th>';
  timeline.forEach(tMonth => {
    const th = document.createElement('th');
    th.innerText = tMonth.label;
    headerTr.appendChild(th);
  });

  const tbody = document.getElementById('table-body');
  tbody.innerHTML = ''; // 초기화

  const sectors = apiData.sectors;
  const history = apiData.history;

  sectors.forEach(sector => {
    const tr = document.createElement('tr');
    
    // 1열: 섹터 명칭
    const nameTd = document.createElement('td');
    nameTd.innerHTML = `<strong>${sector.name}</strong> <span style="font-size: 11px; color: var(--text-muted)">(${sector.ticker})</span>`;
    tr.appendChild(nameTd);

    // 24개 열: 각 개별 월 수익률 데이터
    const sectorHist = history[sector.name] || [];
    
    timeline.forEach(tMonth => {
      const match = sectorHist.find(h => h.year === tMonth.year && h.month === tMonth.month);
      const val = match ? match.value : null;

      const td = document.createElement('td');
      td.className = 'cell-value';

      if (val !== null) {
        const formatted = (val >= 0 ? '+' : '') + val.toFixed(2) + '%';
        if (val > 0) {
          td.classList.add('text-success');
        } else if (val < 0) {
          td.classList.add('text-danger');
        }
        td.innerText = formatted;
      } else {
        td.innerText = '-';
        td.style.color = 'var(--text-muted)';
      }
      
      tr.appendChild(td);
    });

    tbody.appendChild(tr);
  });
}

// 특정 셀 클릭 시 하단 상세 통계 및 연도별 수익률 분포 렌더링
function showDetailView(sectorName, year, monthNum) {
  const detailPanel = document.getElementById('detail-panel');
  detailPanel.style.display = 'block';

  document.getElementById('detail-title').innerText = `${sectorName} - ${year}년 ${monthNum}월 투자 성과 상세 분석`;

  const history = apiData.history[sectorName] || [];
  
  // 1. 현재 선택한 년/월의 개별 수익률 찾기
  const currentMatch = history.find(h => h.year === year && h.month === monthNum);
  const currentVal = currentMatch ? currentMatch.value : 0;

  // 2. 현재 선택한 년/월의 순위 계산
  const sectors = apiData.sectors;
  const monthReturnsForAllSectors = sectors.map(s => {
    const hist = apiData.history[s.name] || [];
    const match = hist.find(h => h.year === year && h.month === monthNum);
    return {
      name: s.name,
      val: match ? match.value : -Infinity
    };
  });
  monthReturnsForAllSectors.sort((a, b) => b.val - a.val);
  
  let rank = 1;
  for (let i = 0; i < monthReturnsForAllSectors.length; i++) {
    if (i > 0 && monthReturnsForAllSectors[i].val < monthReturnsForAllSectors[i - 1].val) {
      rank = i + 1;
    }
    if (monthReturnsForAllSectors[i].name === sectorName) {
      break;
    }
  }

  // 3. UI 바인딩 - 현재 수익률
  const returnLabel = document.getElementById('detail-avg-return');
  returnLabel.innerText = (currentVal >= 0 ? '+' : '') + currentVal.toFixed(2) + '%';
  if (currentVal > 0) {
    returnLabel.className = 'value text-success';
  } else if (currentVal < 0) {
    returnLabel.className = 'value text-danger';
  } else {
    returnLabel.className = 'value';
  }

  // 4. UI 바인딩 - 순위
  document.getElementById('detail-win-rate').innerText = `${rank}위 / ${sectors.length}개 섹터`;
  document.getElementById('detail-win-rate').className = 'value text-warning';

  // 5. 역사적 해당 월(예: 모든 6월)의 데이터 필터링
  const monthHistory = history.filter(mr => mr.month === monthNum);
  
  if (monthHistory.length === 0) {
    document.getElementById('detail-range').innerText = '-';
    document.getElementById('yearly-returns-list').innerHTML = '';
    return;
  }

  const returns = monthHistory.map(h => h.value);
  const maxVal = Math.max(...returns);
  const minVal = Math.min(...returns);
  document.getElementById('detail-range').innerText = `역대 최고 +${maxVal.toFixed(1)}% / 최저 ${minVal.toFixed(1)}%`;

  // 6. 연도별 개별 바 차트 렌더링
  const barList = document.getElementById('yearly-returns-list');
  barList.innerHTML = '';

  const maxAbs = Math.max(...returns.map(r => Math.abs(r)), 1);
  monthHistory.sort((a, b) => a.year - b.year);

  monthHistory.forEach(item => {
    const val = item.value;
    const absVal = Math.abs(val);
    const widthPercent = (absVal / maxAbs) * 100;

    const row = document.createElement('div');
    row.className = 'yearly-bar-item';
    
    // 현재 선택된 연도인 경우 스타일 강조
    const isSelectedYear = item.year === year;
    if (isSelectedYear) {
      row.style.background = 'rgba(99, 102, 241, 0.1)';
      row.style.borderRadius = '6px';
      row.style.padding = '4px 8px';
      row.style.margin = '0 -8px';
      row.style.borderLeft = '3px solid var(--color-primary)';
    }

    const yearLabel = document.createElement('div');
    yearLabel.className = 'yearly-bar-label';
    yearLabel.innerHTML = `${item.year}년${isSelectedYear ? ' <span style="font-size:9px; color:var(--color-primary)">●</span>' : ''}`;

    const track = document.createElement('div');
    track.className = 'yearly-bar-track';

    const fill = document.createElement('div');
    fill.className = `yearly-bar-fill ${val >= 0 ? 'plus' : 'minus'}`;
    
    if (isSelectedYear) {
      fill.style.boxShadow = '0 0 8px rgba(99,102,241,0.6)';
    }

    setTimeout(() => {
      fill.style.width = `${widthPercent}%`;
    }, 10);

    track.appendChild(fill);

    const valLabel = document.createElement('div');
    valLabel.className = `yearly-bar-value ${val >= 0 ? 'text-success' : 'text-danger'}`;
    valLabel.innerText = (val >= 0 ? '+' : '') + val.toFixed(2) + '%';

    row.appendChild(yearLabel);
    row.appendChild(track);
    row.appendChild(valLabel);

    barList.appendChild(row);
  });
  
  detailPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// 모달 다이얼로그용 섹터 테이블 렌더링
function renderModalSectors(customSectorsList) {
  const tbody = document.getElementById('modal-sectors-list');
  tbody.innerHTML = '';

  const sectors = customSectorsList || (apiData ? apiData.sectors : DEFAULT_SETTINGS.sectors);
  sectors.forEach(sec => {
    addSectorRowToModal(sec.name, sec.ticker);
  });
}

// 모달 테이블에 새로운 행 추가 함수
function addSectorRowToModal(name, ticker) {
  const tbody = document.getElementById('modal-sectors-list');
  const tr = document.createElement('tr');

  tr.innerHTML = `
    <td><input type="text" class="form-control sector-name-input" value="${name}"></td>
    <td><input type="text" class="form-control sector-ticker-input" value="${ticker}"></td>
    <td>
      <button class="btn-delete" title="삭제"><i class="fa-solid fa-trash-can"></i></button>
    </td>
  `;

  tr.querySelector('.btn-delete').addEventListener('click', () => {
    tr.remove();
  });

  tbody.appendChild(tr);
}

// CSV 데이터 다운로드
function exportToCSV() {
  if (!apiData) return;
  
  const timeline = getLast24MonthsTimeline();
  let csvContent = '\uFEFF';
  
  const headers = ['산업 섹터', ...timeline.map(t => t.label)];
  csvContent += headers.join(',') + '\n';

  apiData.sectors.forEach(sector => {
    const sectorHist = apiData.history[sector.name] || [];
    const row = [
      `"${sector.name} (${sector.ticker})"`,
      ...timeline.map(tMonth => {
        const match = sectorHist.find(h => h.year === tMonth.year && h.month === tMonth.month);
        return match ? match.value.toFixed(4) : '';
      })
    ].join(',');
    csvContent += row + '\n';
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `QuantCalendar_수익률통계_${apiData.period}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
