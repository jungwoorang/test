import yfinance as yf
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
import ssl

# SSL 인증서 검증 오류 우회 (일부 보안 네트워크 환경 대응)
try:
    ssl._create_default_https_context = ssl._create_unverified_context
except AttributeError:
    pass

# 1. 분석할 섹터 ETF 설정
sectors = {
    '반도체': '091160.KS',
    '2차전지': '305540.KS',
    '바이오/헬스케어': '227540.KS',
    '자동차(경기소비재)': '091180.KS',
    '엔터/게임/인터넷(커뮤니케이션)': '228790.KS',
    '조선/방산/기계(산업재)': '228800.KS',
    '금융(은행/보험)': '139270.KS',
    '철강/화학(소재)': '139250.KS'
}

print("데이터 다운로드 중...")

# 2. 데이터 다운로드 (과거 5년치 월별 데이터 수집)
all_data = []
for name, ticker in sectors.items():
    print(f"다운로드 중: {name} ({ticker})")
    hist = yf.Ticker(ticker).history(period="5y", interval="1mo")
    monthly_return = hist['Close'].pct_change() * 100
    
    # 데이터프레임 형태로 변환하여 월(Month) 정보 추출
    df = monthly_return.to_frame(name='수익률')
    df['섹터'] = name
    df['월'] = df.index.month  # 1, 2, 3 ... 12 추출
    all_data.append(df)

# 하나의 데이터프레임으로 합치기
total_df = pd.concat(all_data).dropna()

# 3. 피벗 테이블로 가로축에 1월~12월 정렬하기 (월별 평균 수익률 계산)
pivot_returns = total_df.pivot_table(
    values='수익률', 
    index='섹터', 
    columns='월', 
    aggfunc='mean'
)

# 컬럼 이름을 '1월', '2월' 형태로 보기 좋게 변경
pivot_returns.columns = [f'{m}월' for m in pivot_returns.columns]

# 4. ★핵심: 각 월(열)별로 섹터 간의 순위 매기기
# 각 월에서 가장 수익률이 높은 섹터가 1등 (ascending=False)
rank_calendar = pivot_returns.rank(axis=0, ascending=False, method='min')

print("\n--- 월별 평균 수익률 ---")
print(pivot_returns.round(2))

print("\n--- 월별 섹터 순위 ---")
print(rank_calendar.astype(int))

# 5. 시각화 (1월~12월 캘린더 히트맵)
plt.figure(figsize=(14, 8))

# 맑은 고딕 또는 애플 고딕 폰트 적용 설정
import platform
if platform.system() == 'Darwin':
    plt.rcParams['font.family'] = 'AppleGothic'
else:
    plt.rcParams['font.family'] = 'Malgun Gothic'
plt.rcParams['axes.unicode_minus'] = False

# 히트맵 그리기 (1등에 가까울수록 진한 녹색, 꼴찌에 가까울수록 진한 적색)
sns.heatmap(rank_calendar, annot=True, fmt=".0f", cmap="RdYlGn_r", cbar=False, linewidths=1)

plt.title("산업 섹터별 월별(1월~12월) 평균 수익률 순위 매트릭스", fontsize=16, pad=15)
plt.xlabel("월 (Month)", fontsize=12)
plt.ylabel("산업 섹터 (Sector)", fontsize=12)
plt.tight_layout()
print("히트맵 이미지를 표시합니다...")
plt.show()
