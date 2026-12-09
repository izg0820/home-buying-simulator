// 계산 로직 (DOM 의존 없음 — 브라우저 전역 + node 테스트 겸용)
// 금액 단위는 전부 만 원, 금리는 연 %

// 정책 기준값 — 정책이 바뀌면 여기만 수정
// 근거: 주택도시기금 상품 페이지·공지, 한국주택금융공사 보도자료·FAQ, 금융위원회 보도자료 (2026.12.8 조회)
// [기사] 표시 값은 공식 원문을 찾지 못하고 언론 보도·블로그로만 확인
// 전제: 부부 모두 무주택인 생애최초 구입, 전용 85㎡ 이하 아파트
const POLICY = {
  asOf: '2026.12',
  dtiCap: 0.6,                                                 // 디딤돌·보금자리 DTI 60%
  // 지역 — capital: 수도권, regulated: 규제지역(서울 전역 + 경기 15곳, 2026.7.1 지정분까지), deduction: 아파트 방공제(방 1개분)
  // 방공제 = 최우선변제 소액임차보증금 — 주택임대차보호법 시행령(2023.2.21 개정) 지역 구간, 집값의 1/2 까지
  // 과밀억제권역 = 수도권정비계획법 시행령 별표1 (인천은 강화·옹진, 서구 검단 일대 8개 동, 경제자유구역, 남동산단 제외)
  regions: {
    seoul: { capital: true, regulated: true, deduction: 5500 },
    regulated: { capital: true, regulated: true, deduction: 4800 },       // 경기 15곳 — 전부 과밀억제권역·용인·화성
    capital: { capital: true, regulated: false, deduction: 4800 },        // 인천·경기 과밀억제권역, 김포·용인·화성
    capitalMid: { capital: true, regulated: false, deduction: 2800 },     // 안산·광주·파주·이천·평택, 인천 송도·청라·영종·검단
    capitalOuter: { capital: true, regulated: false, deduction: 2500 },   // 그 밖 경기, 인천 강화·옹진
    sejong: { capital: false, regulated: false, deduction: 4800 },
    metro: { capital: false, regulated: false, deduction: 2800 },         // 광역시 (군 지역 제외)
    other: { capital: false, regulated: false, deduction: 2500 }
  },
  ltvFirstTime: { capital: 0.7, other: 0.8 },  // 생애최초 LTV — 수도권·규제지역 70% (2025.6.28 계약분~)

  // 주택도시기금 구입자금 (디딤돌·신혼부부전용·신생아 특례) 공통
  fund: {
    netAssetCap: 51100,                       // 부부합산 순자산 5.11억 (2026.1.1 접수분~)
    terms: [10, 15, 20, 30],                  // 40년 이상 없음
    localDiscount: 0.2,                       // 수도권 밖 주택은 표 금리 −0.2%p
    // 방공제: 수도권 아파트는 의무 (2024.12.2~ 맞춤형 관리방안 — 모기지신용보증(MCG)으로 면제 불가)
    // 수도권 밖·아래 저소득 저가 주택은 관리방안 제외 — MCG 가입(보증료)으로 방공제 없이 대출
    roomDeductionExempt: { income: 4000, price: 30000 },       // 연소득 4천 이하 + 3억 이하 주택은 제외
    rateTypeAdd: { variable: 0, fiveYear: 0.1, tenYear: 0.2, fixed: 0.3 }, // 표 금리는 변동(국토부 고시) 기준
    tenYearOnTenTermAdd: 0.3,                 // 10년 고정 후 변동을 만기 10년으로 고르면 0.3%p
    subscriptionPref: { 0: 0, 5: 0.3, 10: 0.4, 15: 0.5 },     // 청약저축 5·10·15년(60·120·180회) 이상
    graduatedAgeUnder: 40                     // 체증식: 만 40세 미만 근로자 + 순수 고정금리만 (수탁은행 공시)
  },
  // 내집마련 디딤돌 — 생애최초 (신혼이 아닌 가구)
  didim: {
    incomeCap: 7000,                          // 생애최초·2자녀 이상 부부합산
    priceCap: { base: 50000, multiChild: 60000 },
    limit: { base: 24000, multiChild: 32000 },               // 지역 차등 없음 (2025.6.28 계약분~)
    brackets: [2000, 4000, 7000, 8500],       // 부부합산 연소득 구간 상한
    rates: {                                  // 2025.3.24 시행, 2026년 변경 없음
      10: [2.85, 3.20, 3.55, 3.90],
      15: [2.95, 3.30, 3.65, 4.00],
      20: [3.05, 3.40, 3.75, 4.10],
      30: [3.10, 3.45, 3.80, 4.15]
    },
    firstTimePref: 0.2,                       // 생애최초·자녀 우대는 중복 불가 → 큰 값 하나
    childPref: [0, 0.3, 0.5, 0.7],
    prefCap: { base: 0.5, threeChildren: 0.7 },
    minRate: 1.5
  },
  // 디딤돌 신혼부부전용 구입자금 — 신혼 + 생애최초
  newlywedFund: {
    incomeCap: 8500,
    singleIncomeCap: 6000,                    // 합산 8.5천 초과 시 대출신청인 1인 6천 이하면 가능 (2026.10.19~)
    singleIncomeAdd: 0.3,                     // 1인 기준은 만기별 최고금리 + 0.3%p
    priceCap: 60000,
    limit: 32000,
    brackets: [2000, 4000, 7000, 8500],
    rates: {
      10: [2.55, 2.90, 3.25, 3.60],
      15: [2.65, 3.00, 3.35, 3.70],
      20: [2.75, 3.10, 3.45, 3.80],
      30: [2.80, 3.15, 3.50, 3.85]
    },
    childPref: [0, 0.3, 0.5, 0.7],
    prefCap: { base: 0.5, threeChildren: 0.7 },
    minRate: 1.2
  },
  // 신생아 특례 디딤돌 — 대출 접수일 기준 2년 내 출산·입양
  newborn: {
    incomeCap: 13000,
    dualIncomeCap: 20000,                     // 맞벌이: 합산 2억 이하 + 각자 1.3억 이하
    priceCap: 90000,
    limit: 40000,
    brackets: [2000, 4000, 6000, 8500, 10000, 13000, 15000, 17000, 20000],
    rates: {
      10: [1.80, 2.15, 2.40, 2.65, 2.90, 3.20, 3.50, 3.85, 4.20],
      15: [1.90, 2.25, 2.50, 2.75, 3.00, 3.30, 3.60, 3.95, 4.30],
      20: [2.00, 2.35, 2.60, 2.85, 3.10, 3.40, 3.70, 4.05, 4.40],
      30: [2.05, 2.40, 2.65, 2.90, 3.20, 3.50, 3.80, 4.15, 4.50]
    },
    specialYears: 5,                          // 특례금리 기본 5년
    afterSpecialIncomeCap: 8500,
    afterSpecialAdd: 0.75,                    // 8.5천 이하: 접수일 기준 신혼전용 최저 2.55 − 특례 최저 1.80 만큼 가산
    // 8.5천 초과: 접수 월별 고시 금리 (한은 예금은행 주담대 금리·은행연합회 분할상환 최저금리 중 낮은 값)
    afterSpecialMarketRate: 4.86,             // 2026.12 접수분 고시값 (11월 4.77) — 접수 월마다 바뀜
    highIncomeFloorAdd: 0.2,                  // 1.3억 초과: 특례금리 + 0.2%p 가 하한
    roomDeductionAbove: 60000,                // 6억 초과 주택은 방공제 (관리방안의 신생아 제외는 6억 이하만)
    existingChildPref: 0.1,                   // 출생 2년 지난 미성년 자녀 1명당, 3번째부터 0.2
    thirdChildPref: 0.2,
    prefCap: 0.5,
    minRate: 1.2
  },
  // 한국주택금융공사 보금자리론 (아낌e — 전자약정·전자등기)
  bogeum: {
    incomeCap: { base: 7000, newlywed: 8500, oneChild: 9000, multiChild: 10000 },
    singleIncomeCap: 7000,                    // 신혼 합산 초과 시 1인 7천 이하면 그 사람이 차주 (2026.10.19~)
    priceCap: 60000,
    limit: 42000,                             // 생애최초 4.2억
    terms: [10, 15, 20, 30, 40, 50],
    termAgeUnder: { 40: { base: 40, newlywed: 50 }, 50: { base: 35, newlywed: 40 } }, // 신청인 만 나이 미만
    rates: { 10: 5.00, 15: 5.10, 20: 5.15, 30: 5.20, 40: 5.25, 50: 5.30 },             // 2026.12 고정금리
    regulatedAdd: 0.2,                        // 규제지역 주택 가산 (2026.7.31~) [기사]
    prefIncomeCap: 7000,                      // 저소득청년·신혼·신생아 우대는 부부합산 7천 이하
    youthPref: 0.1,
    youthAgeUnder: 40,
    newlywedPref: 0.3,                        // 신혼·신생아 우대 중복 불가
    newbornPref: 0.2,
    multiChildPref: { 2: 0.5, 3: 0.7 },
    multiChildIncomeCap: 10000,
    prefCap: 1.0,
    graduatedAgeUnder: 40                     // 체증식: 만 40세 미만, 50년 만기 불가
  },
  // 시중은행 주담대 — 정책대출과 비교용. 금리는 은행마다 달라 화면에서 입력
  bank: {
    terms: [10, 15, 20, 30, 40],
    capitalMaxTerm: 30,                       // 수도권·규제지역 주담대 만기 30년 이내 (2025.6.28~)
    // 수도권·규제지역 주담대 최대 6억 (15억 이하 주택). 수도권 밖은 생애최초 LTV 80% 적용 시 6억 (감독규정 조문 유지)
    // 방공제를 6억에서도 뺌 — 은행 실무 보도(이코노미스트 2026.6.24) 기준, 보수적
    loanCap: 60000,
    dsrCap: 0.4,                              // 은행권 DSR 40%
    // 스트레스 DSR 가산금리 (변동형) — 수도권·규제지역 3.0%p (2025.10.16~), 수도권 밖 0.75%p (2026.12.31까지, 2027년 미발표)
    stressBase: { capital: 3.0, other: 0.75 },
    // 혼합형·주기형 반영 비율 — 고정기간(주기) ÷ 만기가 30% 미만 / 30~50% / 50~70% / 70% 이상
    stressShareBrackets: [0.3, 0.5, 0.7],
    stressRatio: {
      capital: { mixed: [0.8, 0.6, 0.4, 0], periodic: [0.4, 0.3, 0.2, 0] },
      other: { mixed: [0.6, 0.4, 0.2, 0], periodic: [0.3, 0.2, 0.1, 0] }
    },
    fixedYears: 5,                            // 혼합형 고정기간·주기형 변경 주기 5년 가정
    moveInMonths: 6                           // 수도권·규제지역 주택구입 주담대 전입 의무 (2025.6.28~)
  },
  fundMoveIn: { months: 1, residenceYears: 2 }, // 기금 대출: 1개월 내 전입 + 2년 이상 실거주
  credit: {
    // 상환은 5년 원리금균등 가정. DSR 산정은 일시상환 신용대출 기준 원금 ÷ 5년 + 이자 (금융위 2021.10 Q&A)
    months: 60,
    incomeMultiple: 1,                        // 차주별 연소득 이내 — 전 금융권 신용대출·카드론 합산 (2025.6.28~)
    // 1인 1억 — 규제지역 주택은 신용대출 1억 초과 후 1년 안에 사면 회수 (2020.11~),
    // 그 밖 지역도 국민·하나·우리·농협 등이 1억 상한 (2026.6~) [기사]. 1억 이하라 신용대출 스트레스 DSR(1억 초과분)도 없음
    perPersonCap: 10000
  },
  acqTaxRelief: { max: 200, priceCap: 120000 } // 생애최초 취득세 감면 (2028.12.31까지 연장)
};

// 근로소득 실수령 추정용 요율 (2026, 근로자 부담분)
// ponytail: 본인 1인 공제·비과세 0 가정. 부양가족·비과세 수당 반영이 필요하면 입력 항목 추가
const TAX = {
  pension: 0.0475,          // 국민연금 4.75%
  pensionMonthlyCap: 637,   // 국민연금 기준소득월액 상한 (근사)
  health: 0.03595,          // 건강보험 3.595%
  care: 0.004724,           // 장기요양 (소득 대비)
  employment: 0.009         // 고용보험 0.9%
};

/**
 * 근로소득공제 계산
 * @param gross 총급여 (연)
 * @return 공제액
 */
function earnedIncomeDeduction(gross) {
  let d;
  if (gross <= 500) d = gross * 0.7;
  else if (gross <= 1500) d = 350 + (gross - 500) * 0.4;
  else if (gross <= 4500) d = 750 + (gross - 1500) * 0.15;
  else if (gross <= 10000) d = 1200 + (gross - 4500) * 0.05;
  else d = 1475 + (gross - 10000) * 0.02;
  return Math.min(2000, d);
}

/**
 * 과세표준에 대한 종합소득세 산출세액 계산
 * @param base 과세표준
 * @return 산출세액
 */
function progressiveTax(base) {
  const brackets = [
    [1400, 0.06, 0], [5000, 0.15, 126], [8800, 0.24, 576], [15000, 0.35, 1544],
    [30000, 0.38, 1994], [50000, 0.40, 2594], [100000, 0.42, 3594], [Infinity, 0.45, 6594]
  ];
  if (base <= 0) return 0;
  const [, rate, deduct] = brackets.find(([upper]) => base <= upper);
  return base * rate - deduct;
}

/**
 * 근로소득세액공제 계산
 * @param calcTax 산출세액
 * @param gross 총급여
 * @return 세액공제액
 */
function earnedIncomeTaxCredit(calcTax, gross) {
  const credit = calcTax <= 130 ? calcTax * 0.55 : 71.5 + (calcTax - 130) * 0.3;
  let limit;
  if (gross <= 3300) limit = 74;
  else if (gross <= 7000) limit = Math.max(66, 74 - (gross - 3300) * 0.008);
  else if (gross <= 12000) limit = Math.max(50, 66 - (gross - 7000) * 0.5);
  else limit = Math.max(20, 50 - (gross - 12000) * 0.5);
  return Math.min(credit, limit);
}

/**
 * 세전 연봉으로 세후 월 실수령액 추정
 * @param annual 세전 연봉
 * @return 월 실수령액 (추정)
 */
function estimateNetMonthly(annual) {
  if (!(annual > 0)) return 0;
  const pension = Math.min(annual / 12, TAX.pensionMonthlyCap) * 12 * TAX.pension;
  const health = annual * TAX.health;
  const care = annual * TAX.care;
  const employment = annual * TAX.employment;
  const insurance = pension + health + care + employment;

  const earnedIncome = annual - earnedIncomeDeduction(annual);
  const base = earnedIncome - 150 - pension - (health + care + employment); // 본인공제·연금·특별소득공제
  const calcTax = progressiveTax(base);
  const incomeTax = Math.max(0, calcTax - earnedIncomeTaxCredit(calcTax, annual) - 13); // 표준세액공제 13만
  const totalTax = incomeTax * 1.1; // 지방소득세 10%

  return (annual - insurance - totalTax) / 12;
}

/**
 * 매매가 기준 부대비용(취득세·중개보수·등기비) 계산 — 전용 85㎡ 이하 주택
 * @param priceManwon 매매가
 * @param isFirstTimeTax 생애최초 취득세 감면 적용 여부
 * @param includeBrokerVat 중개보수 부가세 포함 여부
 * @return 항목별 금액
 */
function calculateClosingCosts(priceManwon, isFirstTimeTax, includeBrokerVat) {
  // 1. 취득세 + 지방교육세
  const priceEok = priceManwon / 10000;
  let acqTaxRatePct;
  if (priceManwon <= 60000) acqTaxRatePct = 1.0;
  else if (priceManwon <= 90000) acqTaxRatePct = (priceEok * 2) / 3 - 3;
  else acqTaxRatePct = 3.0;
  const totalTaxRatePct = acqTaxRatePct * 1.1;
  const rawTax = Math.round(priceManwon * (totalTaxRatePct / 100));
  const discount = (isFirstTimeTax && priceManwon <= POLICY.acqTaxRelief.priceCap)
    ? Math.min(POLICY.acqTaxRelief.max, rawTax) : 0;
  const finalTax = Math.max(0, rawTax - discount);

  // 2. 중개보수 상한요율 (서울·인천·경기 주택 매매)
  let brokerRatePct = 0.4;
  let brokerCap = Infinity;
  if (priceManwon < 20000) { brokerRatePct = 0.5; brokerCap = 80; }
  else if (priceManwon < 90000) brokerRatePct = 0.4;
  else if (priceManwon < 120000) brokerRatePct = 0.5;
  else brokerRatePct = 0.6;
  const baseBrokerFee = Math.min(brokerCap, Math.round(priceManwon * (brokerRatePct / 100)));
  const brokerVatAmt = includeBrokerVat ? Math.round(baseBrokerFee * 0.1) : 0;
  const finalBrokerFee = baseBrokerFee + brokerVatAmt;

  // 3. 등기비용 (인지세 + 국민주택채권 할인액 + 법무사 보수)
  // ponytail: 채권 할인율·법무사 보수는 근사치. 지역별 채권매입률 표가 필요하면 지역 선택 추가
  const stampTax = priceManwon > 100000 ? 35 : 15;
  const bondDiscount = Math.round(priceManwon * 0.0035);
  const lawyerFee = Math.round(55 + Math.max(0, priceManwon - 30000) * 0.0005);
  const finalRegFee = stampTax + bondDiscount + lawyerFee;

  return {
    acqTaxRatePct, totalTaxRatePct, rawTax, discount, finalTax,
    brokerRatePct, baseBrokerFee, brokerVatAmt, finalBrokerFee,
    stampTax, bondDiscount, lawyerFee, finalRegFee,
    totalClosing: finalTax + finalBrokerFee + finalRegFee
  };
}

/**
 * 만원 단위 한글 금액 포맷
 * @param val 금액
 * @param withUnit '원' 접미 여부
 * @return 포맷 문자열
 */
function formatManwon(val, withUnit = true) {
  const rounded = Math.round(val);
  if (rounded === 0) return withUnit ? '0만 원' : '0만';
  const sign = rounded < 0 ? '-' : '';
  const absVal = Math.abs(rounded);
  const eok = Math.floor(absVal / 10000);
  const man = absVal % 10000;
  let str = '';
  if (eok > 0) {
    str += `${eok}억`;
    if (man > 0) str += ` ${man.toLocaleString()}만`;
  } else {
    str += `${man.toLocaleString()}만`;
  }
  return sign + str + (withUnit ? ' 원' : '');
}

/**
 * 원리금균등 월 상환액 계산
 */
function calcMonthlyPayment(principal, annualRate, months) {
  if (principal <= 0 || months <= 0) return 0;
  if (annualRate <= 0) return principal / months;
  const r = annualRate / 100 / 12;
  const pow = Math.pow(1 + r, months);
  return (principal * r * pow) / (pow - 1);
}

/**
 * 원리금균등 경과 개월 시점 잔여 원금 계산
 */
function calcRemainingPrincipal(principal, annualRate, totalMonths, elapsedMonths) {
  if (principal <= 0 || elapsedMonths >= totalMonths) return 0;
  if (elapsedMonths <= 0) return principal;
  if (annualRate <= 0) return principal * (1 - elapsedMonths / totalMonths);
  const r = annualRate / 100 / 12;
  const powTotal = Math.pow(1 + r, totalMonths);
  const powElapsed = Math.pow(1 + r, elapsedMonths);
  return Math.max(0, principal * (powTotal - powElapsed) / (powTotal - 1));
}

// 기금 대출 금리유형 이름 (화면 선택지와 공유)
const FUND_RATE_TYPE_LABELS = {
  variable: '변동(국토부 고시)',
  fiveYear: '5년 단위 변동',
  tenYear: '10년 고정 후 변동',
  fixed: '순수 고정'
};

// 체증식: 월 원리금이 매달 같은 금액씩 늘어남 (HF 정의) — k회차 = 1회차 × (1 + 증가율 × (k − 1))
// 증가율은 HF 공개 예시(2022.6 보도: 보금자리 3억·4.6%·40년 → 1회 약 117만, 60회 약 124만, 첫 10년 부담 1,528만 감소)를
// 셋 다 재현하는 값. 1회차가 첫 달 이자보다 작아지면(원금이 늘어남) 1회차 = 첫 달 이자가 되도록 증가율을 낮춤
// ponytail: HF·기금의 실제 체증 산식은 비공개 — 예시 1건에 맞춘 근사라 금리·만기가 다르면 오차가 있을 수 있음
const GRADUATED_MONTHLY_STEP = 0.000985;

/**
 * 체증식 회차별 가중치 합 계산 — 기준액 × 가중치 합 = 남은 원금
 * @param r 월 금리
 * @param step 월 증가율
 * @param fromMonth 첫 회차 번호 (1부터)
 * @param totalMonths 전체 회차 수
 * @return 가중치 합
 */
function graduatedWeight(r, step, fromMonth, totalMonths) {
  let weight = 0;
  for (let k = fromMonth; k <= totalMonths; k++) {
    weight += (1 + step * (k - 1)) / Math.pow(1 + r, k - fromMonth + 1);
  }
  return weight;
}

/**
 * 체증식 월 증가율 결정 — 1회차가 첫 달 이자 이상이 되는 범위에서 기본 증가율
 * @param annualRate 연 금리(%)
 * @param totalMonths 전체 회차 수
 * @return 월 증가율
 */
function graduatedStep(annualRate, totalMonths) {
  const r = annualRate / 100 / 12;
  if (r <= 0) return GRADUATED_MONTHLY_STEP;
  // 1회차 = 첫 달 이자가 되는 증가율: 1 / (Σv^k + step·Σ(k−1)v^k) = r 의 해
  const plain = graduatedWeight(r, 0, 1, totalMonths);
  const slope = graduatedWeight(r, 1, 1, totalMonths) - plain;
  return Math.min(GRADUATED_MONTHLY_STEP, (1 / r - plain) / slope);
}

/**
 * 원금 1당 DTI 산정 월 상환액 계산 — 원리금균등은 첫 회, 체증식은 첫 10년(만기 10년이면 5년) 평균
 * DTI 체증식 기준: HF 업무처리기준 (검색 색인으로 확인)
 * @param annualRate 연 금리(%)
 * @param term 만기(년)
 * @param graduated 체증식 여부
 * @return 원금 1당 월 상환액
 */
function dtiMonthlyPerPrincipal(annualRate, term, graduated) {
  const months = term * 12;
  if (!graduated) return calcMonthlyPayment(1, annualRate, months);
  const step = graduatedStep(annualRate, months);
  const avgMonths = (term > 10 ? 10 : 5) * 12;
  return (1 + step * (avgMonths - 1) / 2) / graduatedWeight(annualRate / 100 / 12, step, 1, months);
}

/**
 * 대출 한 건의 상환 스케줄 생성 (원리금균등·체증식, 중간 금리 변경 시 남은 원금으로 재산정)
 * @param loan { principal, years, rate, rateAfter, changeYear, graduated }
 *   rateAfter: changeYear 년 경과 후 적용 금리 (없으면 null)
 * @return { monthlyByYear, remainingByYear, totalInterest } — 배열 첨자는 경과 연수
 */
function buildLoanSchedule({ principal, years, rate, rateAfter = null, changeYear = 0, graduated = false }) {
  const totalMonths = years * 12;
  if (principal <= 0 || totalMonths <= 0) {
    return {
      monthlyByYear: Array(years + 1).fill(0),
      remainingByYear: Array(years + 1).fill(0),
      totalInterest: 0
    };
  }

  // 체증식 증가율은 처음 금리로 정하고, 금리가 바뀌면 같은 증가율로 남은 원금을 다시 나눔
  const step = graduated ? graduatedStep(rate, totalMonths) : 0;

  let balance = principal;
  let totalInterest = 0;
  let payment = 0;
  let paymentRate = null;
  const monthlyByYear = [0];
  const remainingByYear = [principal];

  for (let y = 1; y <= years; y++) {
    const annualRate = rateAfter !== null && y > changeYear ? rateAfter : rate;
    let yearPaymentSum = 0;
    for (let m = 1; m <= 12; m++) {
      const monthIdx = (y - 1) * 12 + m;
      const interest = balance * annualRate / 100 / 12;
      // 금리가 바뀌는 달에 남은 원금·기간으로 상환액 재산정 (체증식은 1회차 기준액)
      if (annualRate !== paymentRate) {
        payment = graduated
          ? balance / graduatedWeight(annualRate / 100 / 12, step, monthIdx, totalMonths)
          : calcMonthlyPayment(balance, annualRate, totalMonths - monthIdx + 1);
        paymentRate = annualRate;
      }
      let principalPaid = (graduated ? payment * (1 + step * (monthIdx - 1)) : payment) - interest;
      if (monthIdx === totalMonths || principalPaid > balance) principalPaid = balance;
      balance = Math.max(0, balance - principalPaid);
      totalInterest += interest;
      yearPaymentSum += principalPaid + interest;
    }
    monthlyByYear.push(yearPaymentSum / 12);
    remainingByYear.push(balance);
  }

  return { monthlyByYear, remainingByYear, totalInterest };
}

/**
 * 월 상환 가능액으로 빌릴 수 있는 최대 원금 계산 (원리금균등 역산)
 * @param monthly 월 상환 가능액
 * @param annualRate 연 금리(%)
 * @param months 상환 개월 수
 * @return 최대 원금 (상환 여력이 없으면 0)
 */
function maxPrincipalForMonthly(monthly, annualRate, months) {
  if (!(monthly > 0) || months <= 0) return 0;
  if (annualRate <= 0) return monthly * months;
  const r = annualRate / 100 / 12;
  return monthly * (1 - Math.pow(1 + r, -months)) / r;
}

/**
 * 소득 구간 칸 번호 조회
 * @param brackets 구간 상한 목록 (오름차순, 이하 기준)
 * @param income 연소득
 * @return 칸 번호 (마지막 상한 초과면 -1)
 */
function bracketIndex(brackets, income) {
  return brackets.findIndex(upper => income <= upper);
}

/**
 * 가능한 만기 중 요청 만기에 맞는 만기 선택 (요청 이하 중 최장, 없으면 최단)
 * @param terms 가능한 만기 목록
 * @param requested 요청 만기
 * @return 적용 만기
 */
function resolveTerm(terms, requested) {
  const fit = terms.filter(t => t <= requested);
  return fit.length > 0 ? Math.max(...fit) : Math.min(...terms);
}

/**
 * 신혼 1인 소득 기준 명의자 선택 — 소득 있는 배우자 중 기준 이하, 둘 다면 DTI 여유가 큰 고소득 쪽
 * @param s 상태
 * @param cap 1인 소득 상한
 * @return 'salary1' | 'salary2' | null
 */
function pickSingleBorrower(s, cap) {
  const candidates = ['salary1', 'salary2']
    .filter(k => s[k] > 0 && s[k] <= cap)
    .sort((a, b) => s[b] - s[a]);
  return candidates[0] || null;
}

const manwon = (v) => `${Math.round(v).toLocaleString()}만`;
const percent = (ratio) => `${Math.round(ratio * 100)}%`;
const borrowerName = (key) => (key === 'salary1' ? '본인' : '배우자');
// 한도 항목 이름 — 용어를 몰라도 읽히게 뜻을 앞에, 용어는 괄호에
const ltvLabel = (ctx) => `집값의 ${percent(ctx.ltvRate)}(LTV)`;
const dtiLabel = (extra) => `소득의 ${percent(POLICY.dtiCap)}까지 상환(DTI${extra ? `, ${extra}` : ''})`;
const dsrLabel = (extra) => `소득의 ${percent(POLICY.bank.dsrCap)}까지 상환(DSR${extra ? `, ${extra}` : ''})`;

/**
 * 기준 금리에 가산·우대 항목을 더해 최종 금리 확정
 * @param baseRate 기준 금리
 * @param adds 가산·지역 조정 항목 [{ label, value }] (우대 상한 밖)
 * @param prefs 우대 항목 [{ label, value }] (양수, 상한 안)
 * @param prefCap 우대 합산 상한
 * @param minRate 최저 적용 금리
 * @return { rate, items } — items 는 화면 표시용 (value 음수 = 인하)
 */
function finalizeRate(baseRate, adds, prefs, prefCap, minRate) {
  const items = [...adds];
  prefs.forEach(p => items.push({ label: p.label, value: -p.value }));
  const prefSum = prefs.reduce((sum, p) => sum + p.value, 0);
  if (prefSum > prefCap) items.push({ label: `우대 상한 ${prefCap}%p 초과분`, value: prefSum - prefCap });
  const raw = items.reduce((sum, it) => sum + it.value, baseRate);
  const rate = Math.max(minRate, raw);
  if (rate > raw) items.push({ label: `최저금리 ${minRate}% 적용`, value: rate - raw });
  return { rate: Math.round(rate * 100) / 100, items };
}

/**
 * 한도 후보 중 가장 작은 값 선택
 * @param limits [{ label, value }]
 * @return { principal, binding }
 */
function applyLimits(limits) {
  const min = limits.reduce((a, b) => (b.value < a.value ? b : a));
  return { principal: Math.max(0, Math.floor(min.value)), binding: min.label };
}

/**
 * DTI 기준 최대 원금 계산
 * @param income DTI 산정 연소득
 * @param debtMonthly 다른 대출 월 상환액
 * @param otherMortgageMonthly 함께 받는 다른 주담대 월 상환액
 * @param rate 금리
 * @param term 만기(년)
 * @param graduated 체증식 여부 (첫 10년 평균 상환액으로 심사)
 * @return 최대 원금
 */
function dtiMaxPrincipal(income, debtMonthly, otherMortgageMonthly, rate, term, graduated = false) {
  const room = POLICY.dtiCap * income / 12 - debtMonthly - otherMortgageMonthly;
  if (!(room > 0)) return 0;
  return Math.floor(room / dtiMonthlyPerPrincipal(rate, term, graduated));
}

/**
 * 심사 공통 값 계산
 * @param s 상태
 * @return { income, region, isCapital, isRegulated, ltvRate, ltvAmount, roomDeduction }
 *   isCapital: 수도권·규제지역 (LTV·스트레스 DSR·전입 의무 기준), roomDeduction: 아파트 방공제 (집값의 1/2 까지)
 */
function loanContext(s) {
  const region = POLICY.regions[s.region] || POLICY.regions.seoul;
  const isCapital = region.capital || region.regulated;
  const ltvRate = POLICY.ltvFirstTime[isCapital ? 'capital' : 'other'];
  return {
    income: s.salary1 + s.salary2,
    region, isCapital, isRegulated: region.regulated,
    ltvRate,
    ltvAmount: Math.floor(s.price * ltvRate),
    roomDeduction: Math.min(region.deduction, Math.floor(s.price / 2))
  };
}

/**
 * 대상이 아닌 상품 결과 생성
 */
function ineligibleLoan(type, label, reasons, extra = {}) {
  return {
    type, label, eligible: false, reasons, notes: [], parts: [],
    principal: 0, rate: null, limits: [], binding: null,
    dtiIncome: null, borrowerKey: null, terms: [], canGraduate: false, graduateNote: '', ...extra
  };
}

/**
 * 대상인 상품 결과 생성 — 원금 합계·가중 금리 계산 포함
 */
function eligibleLoan(type, label, fields) {
  const principal = fields.parts.reduce((sum, p) => sum + p.principal, 0);
  const rate = principal > 0
    ? fields.parts.reduce((sum, p) => sum + p.rate * p.principal, 0) / principal
    : fields.parts[0].rate;
  return { type, label, eligible: true, reasons: [], notes: [], principal, rate, ...fields };
}

/**
 * 기금 대출 체증식 가능 여부 확인
 * @return { canGraduate, graduateNote }
 */
function fundGraduation(s, isFixedRate) {
  if (s.age >= POLICY.fund.graduatedAgeUnder) return { canGraduate: false, graduateNote: '체증식은 만 40세 미만만 고를 수 있습니다.' };
  if (!isFixedRate) return { canGraduate: false, graduateNote: '기금 대출 체증식은 순수 고정금리일 때만 고를 수 있습니다.' };
  return { canGraduate: true, graduateNote: '기금 대출 체증식은 근로소득자만 받을 수 있습니다(사업소득자 제외).' };
}

// 체증식을 골랐고 그 상품에서 가능한지 확인
const usesGraduated = (s, graduation) => s.repayType === 'graduated' && graduation.canGraduate;

/**
 * 디딤돌 방공제 금액 계산 — 수도권 아파트만 의무, 그 밖은 MCG 가입으로 면제
 * @param s 상태
 * @param ctx 심사 공통 값
 * @return 방공제 금액
 */
function fundRoomDeduction(s, ctx) {
  const ex = POLICY.fund.roomDeductionExempt;
  if (!ctx.region.capital) return 0;
  if (ctx.income <= ex.income && s.price <= ex.price) return 0;
  return ctx.roomDeduction;
}

// 전입·실거주 의무 안내 (기금 대출 / 수도권·규제지역 주담대)
const FUND_MOVE_IN_NOTE = `대출을 받은 뒤 ${POLICY.fundMoveIn.months}개월 안에 전입하고 ${POLICY.fundMoveIn.residenceYears}년 이상 실제로 살아야 합니다. 어기면 대출이 회수됩니다.`;
// 나이 입력은 본인 것뿐이라 배우자 명의 신청이면 안내
const SPOUSE_AGE_NOTE = '만기·체증식의 나이 조건은 본인 나이로 계산했습니다. 신청인인 배우자의 나이가 다르면 결과가 달라질 수 있습니다.';
// 체증식 DTI 심사 기준 (한도 이름에 붙임) — 만기 10년이면 첫 5년
const graduatedDtiNote = (term) => `체증식 첫 ${term > 10 ? 10 : 5}년 평균`;
const CAPITAL_MOVE_IN_NOTE = `수도권·규제지역 주택은 대출을 받은 뒤 ${POLICY.bank.moveInMonths}개월 안에 전입해야 합니다.`;

/**
 * 디딤돌 심사 — 신혼이면 신혼부부전용, 아니면 생애최초 디딤돌
 * @param s 상태
 * @param ctx 심사 공통 값
 * @return 상품 결과
 */
function evaluateDidim(s, ctx) {
  const isNewlywed = s.newlywed;
  const spec = isNewlywed ? POLICY.newlywedFund : POLICY.didim;
  const label = isNewlywed ? '디딤돌 신혼부부전용' : '디딤돌 생애최초';
  const isMultiChild = s.children >= 2;
  const reasons = [];

  const priceCap = isNewlywed ? spec.priceCap : spec.priceCap[isMultiChild ? 'multiChild' : 'base'];
  if (s.price > priceCap) reasons.push(`주택가격 ${formatManwon(priceCap, false)} 초과`);
  if (s.netAsset > POLICY.fund.netAssetCap) {
    reasons.push(`부부합산 순자산 ${formatManwon(POLICY.fund.netAssetCap, false)} 초과`);
  }

  let borrowerKey = null;
  if (ctx.income > spec.incomeCap) {
    borrowerKey = isNewlywed ? pickSingleBorrower(s, spec.singleIncomeCap) : null;
    if (!borrowerKey) {
      reasons.push(isNewlywed
        ? `부부합산 연소득 ${manwon(spec.incomeCap)} 초과, 1인 소득 기준(${manwon(spec.singleIncomeCap)} 이하)으로 신청할 사람도 없음`
        : `부부합산 연소득 ${manwon(spec.incomeCap)} 초과`);
    }
  }
  if (reasons.length > 0) return ineligibleLoan('didimdol', label, reasons);

  const term = resolveTerm(POLICY.fund.terms, s.term);
  const table = spec.rates[term];
  const baseRate = borrowerKey ? table[table.length - 1] : table[bracketIndex(spec.brackets, ctx.income)];
  const adds = [];
  if (borrowerKey) adds.push({ label: '1인 소득 기준 가산', value: spec.singleIncomeAdd });
  const typeAdd = s.fundRateType === 'tenYear' && term === 10
    ? POLICY.fund.tenYearOnTenTermAdd
    : POLICY.fund.rateTypeAdd[s.fundRateType];
  if (typeAdd > 0) adds.push({ label: `${FUND_RATE_TYPE_LABELS[s.fundRateType]} 가산`, value: typeAdd });
  if (!ctx.isCapital) adds.push({ label: '수도권 밖 주택 금리 인하', value: -POLICY.fund.localDiscount });

  const prefs = [];
  const childPref = spec.childPref[Math.min(3, s.children)];
  const firstTimePref = isNewlywed ? 0 : spec.firstTimePref;
  if (childPref >= firstTimePref && childPref > 0) prefs.push({ label: `자녀 ${s.children >= 3 ? '3명 이상' : `${s.children}명`} 우대`, value: childPref });
  else if (firstTimePref > 0) prefs.push({ label: '생애최초 우대', value: firstTimePref });
  const subPref = POLICY.fund.subscriptionPref[s.subscription] || 0;
  if (subPref > 0) prefs.push({ label: `청약저축 ${s.subscription}년 이상 우대`, value: subPref });
  const prefCap = s.children >= 3 ? spec.prefCap.threeChildren : spec.prefCap.base;
  const { rate, items } = finalizeRate(baseRate, adds, prefs, prefCap, spec.minRate);

  const graduation = fundGraduation(s, s.fundRateType === 'fixed');
  const isGraduated = usesGraduated(s, graduation);
  const deduction = fundRoomDeduction(s, ctx);
  const dtiIncome = borrowerKey ? s[borrowerKey] : ctx.income;
  const limits = [
    { label: '상품 한도', value: isNewlywed ? spec.limit : spec.limit[isMultiChild ? 'multiChild' : 'base'] },
    { label: `${ltvLabel(ctx)}${deduction > 0 ? ' − 방공제' : ''}`, value: ctx.ltvAmount - deduction },
    { label: dtiLabel(isGraduated ? graduatedDtiNote(term) : ''), value: dtiMaxPrincipal(dtiIncome, s.debtMonthly, 0, rate, term, isGraduated) }
  ];
  const { principal, binding } = applyLimits(limits);

  const notes = [];
  if (borrowerKey) {
    notes.push(`${borrowerName(borrowerKey)}(연 ${manwon(s[borrowerKey])}) 명의로 신청해 신혼부부 1인 소득 기준을 적용했습니다. 금리가 ${spec.singleIncomeAdd}%p 더 붙고, DTI는 ${borrowerName(borrowerKey)} 소득만으로 심사합니다. 매매계약자와 대출 신청인이 같아야 합니다.`);
    if (borrowerKey === 'salary2') notes.push(SPOUSE_AGE_NOTE);
  }
  if (deduction > 0) notes.push(`수도권 아파트라 방공제 ${manwon(deduction)}을 뺐습니다. 보증(MCG)으로도 면제되지 않습니다.`);
  else if (ctx.roomDeduction > 0) {
    notes.push(`${ctx.region.capital ? '연소득이 4천만 이하이고 집값이 3억 이하라' : '수도권 밖 주택이라'} 방공제 ${manwon(ctx.roomDeduction)}을 빼지 않고 모기지신용보증(MCG, 보증료 있음)으로 계산했습니다. 은행이 MCG를 받아 주지 않으면 한도가 그만큼 줄어듭니다.`);
  }
  if (s.term > Math.max(...POLICY.fund.terms)) notes.push('기금 대출은 만기가 최장 30년입니다.');
  notes.push(FUND_MOVE_IN_NOTE);

  return eligibleLoan('didimdol', label, {
    notes,
    parts: [{ key: 'fund', label, principal, term, rate, baseRate, items, rateAfter: null, changeYear: 0 }],
    limits, binding, dtiIncome, borrowerKey,
    terms: POLICY.fund.terms,
    ...graduation
  });
}

/**
 * 신생아 특례 디딤돌 심사
 * @param s 상태
 * @param ctx 심사 공통 값
 * @return 상품 결과
 */
function evaluateNewborn(s, ctx) {
  const spec = POLICY.newborn;
  const label = '신생아 특례 디딤돌';
  const reasons = [];
  if (!s.newborn) return ineligibleLoan('newborn', label, ['최근 2년 내 출산·입양한 가구만 대상 (출산 예정은 제외)']);

  const isDual = s.salary1 > 0 && s.salary2 > 0;
  if (isDual && (ctx.income > spec.dualIncomeCap || Math.max(s.salary1, s.salary2) > spec.incomeCap)) {
    reasons.push(`맞벌이 부부합산 연소득 ${formatManwon(spec.dualIncomeCap, false)} 초과 또는 1인 ${formatManwon(spec.incomeCap, false)} 초과`);
  } else if (!isDual && ctx.income > spec.incomeCap) {
    reasons.push(`외벌이 연소득 ${formatManwon(spec.incomeCap, false)} 초과`);
  }
  if (s.price > spec.priceCap) reasons.push(`주택가격 ${formatManwon(spec.priceCap, false)} 초과`);
  if (s.netAsset > POLICY.fund.netAssetCap) {
    reasons.push(`부부합산 순자산 ${formatManwon(POLICY.fund.netAssetCap, false)} 초과`);
  }
  if (reasons.length > 0) return ineligibleLoan('newborn', label, reasons);

  const term = resolveTerm(POLICY.fund.terms, s.term);
  const table = spec.rates[term];
  const baseRate = table[bracketIndex(spec.brackets, ctx.income)];
  const adds = ctx.isCapital ? [] : [{ label: '수도권 밖 주택 금리 인하', value: -POLICY.fund.localDiscount }];

  const prefs = [];
  const subPref = POLICY.fund.subscriptionPref[s.subscription] || 0;
  if (subPref > 0) prefs.push({ label: `청약저축 ${s.subscription}년 이상 우대`, value: subPref });
  // 자녀 수에는 이번 신생아가 포함 — 그 외 자녀를 출생 2년 지난 기존 자녀로 봄
  const existing = Math.max(0, s.children - 1);
  const childPref = Math.min(existing, 2) * spec.existingChildPref + Math.max(0, existing - 2) * spec.thirdChildPref;
  if (childPref > 0) prefs.push({ label: `기존 자녀 ${existing}명 우대`, value: childPref });
  const { rate, items } = finalizeRate(baseRate, adds, prefs, spec.prefCap, spec.minRate);

  // 특례기간 종료 후 금리
  let rateAfter;
  const isHighIncome = ctx.income > spec.afterSpecialIncomeCap;
  if (!isHighIncome) {
    rateAfter = rate + spec.afterSpecialAdd;
  } else {
    // 접수 월 고시 금리. 하한: 1.3억 이하는 8.5천 이하 구간 종료 후 최고금리, 초과는 특례 + 0.2%p
    const floor = ctx.income <= spec.incomeCap
      ? table[bracketIndex(spec.brackets, spec.afterSpecialIncomeCap)] + spec.afterSpecialAdd
      : rate + spec.highIncomeFloorAdd;
    rateAfter = Math.max(floor, spec.afterSpecialMarketRate);
  }
  rateAfter = Math.round(rateAfter * 100) / 100;

  // 6억 초과는 원래 방공제 대상 — 지역 구분 근거를 못 찾아 전국 적용 (수도권 밖은 상품 한도 4억이 먼저 걸려 금액 영향 없음)
  const deduction = s.price > spec.roomDeductionAbove ? ctx.roomDeduction : 0;
  const graduation = fundGraduation(s, true);
  const isGraduated = usesGraduated(s, graduation);
  const limits = [
    { label: '상품 한도', value: spec.limit },
    { label: `${ltvLabel(ctx)}${deduction > 0 ? ' − 방공제' : ''}`, value: ctx.ltvAmount - deduction },
    { label: dtiLabel(isGraduated ? graduatedDtiNote(term) : ''), value: dtiMaxPrincipal(ctx.income, s.debtMonthly, 0, rate, term, isGraduated) }
  ];
  const { principal, binding } = applyLimits(limits);
  const afterNote = isHighIncome
    ? ` 연소득이 8,500만을 넘어 접수한 달의 고시 금리를 적용했습니다. 고시 금리는 매달 바뀌며, ${POLICY.asOf} 접수분은 ${spec.afterSpecialMarketRate}%입니다.`
    : '';
  const notes = [
    `특례금리는 ${spec.specialYears}년 동안 적용되고, 6년 차부터 연 ${rateAfter.toFixed(2)}%로 오릅니다.${afterNote} 특례 기간 중 추가로 출산하면 1명당 5년씩 늘어납니다(최장 20년).`
  ];
  if (deduction > 0) notes.push(`6억 초과 주택이라 방공제 ${manwon(deduction)}을 뺐습니다.`);
  if (s.term > Math.max(...POLICY.fund.terms)) notes.push('기금 대출은 만기가 최장 30년입니다.');
  notes.push(FUND_MOVE_IN_NOTE);

  return eligibleLoan('newborn', label, {
    notes,
    parts: [{ key: 'fund', label, principal, term, rate, baseRate, items, rateAfter, changeYear: spec.specialYears }],
    limits, binding, dtiIncome: ctx.income, borrowerKey: null,
    terms: POLICY.fund.terms,
    ...graduation
  });
}

/**
 * 보금자리론 소득 기준 조회 (자녀 수·신혼 여부 중 가장 유리한 기준)
 */
function bogeumIncomeCap(s) {
  const cap = POLICY.bogeum.incomeCap;
  if (s.children >= 2) return cap.multiChild;
  if (s.children === 1) return cap.oneChild;
  return s.newlywed ? cap.newlywed : cap.base;
}

/**
 * 보금자리론 만기 가능 여부 확인 (40·50년은 신청인 나이 제한)
 */
function isBogeumTermAllowed(s, term) {
  const rule = POLICY.bogeum.termAgeUnder[term];
  if (!rule) return true;
  return s.age < (s.newlywed ? rule.newlywed : rule.base);
}

/**
 * 보금자리론 심사
 * @param s 상태
 * @param ctx 심사 공통 값
 * @param borrower 1인 소득 특례 명의자 지정 (혼합에서 기금 대출과 명의를 맞출 때, 없으면 자동 선택)
 * @return 상품 결과
 */
function evaluateBogeum(s, ctx, borrower = null) {
  const spec = POLICY.bogeum;
  const label = '보금자리론';
  const reasons = [];
  if (s.price > spec.priceCap) reasons.push(`주택가격 ${formatManwon(spec.priceCap, false)} 초과`);

  const incomeCap = bogeumIncomeCap(s);
  let borrowerKey = null;
  if (ctx.income > incomeCap) {
    const candidate = borrower || pickSingleBorrower(s, spec.singleIncomeCap);
    const isCandidateOk = candidate && s[candidate] > 0 && s[candidate] <= spec.singleIncomeCap;
    borrowerKey = s.newlywed && isCandidateOk ? candidate : null;
    if (!borrowerKey) {
      reasons.push(s.newlywed
        ? `부부합산 연소득 ${manwon(incomeCap)} 초과, 1인 소득 특례(${manwon(spec.singleIncomeCap)} 이하)로 신청할 사람도 없음`
        : `부부합산 연소득 ${manwon(incomeCap)} 초과`);
    }
  }
  if (reasons.length > 0) return ineligibleLoan('bogeum', label, reasons);

  const terms = spec.terms.filter(t => isBogeumTermAllowed(s, t));
  const term = resolveTerm(terms, s.term);
  const baseRate = spec.rates[term];
  const adds = ctx.isRegulated ? [{ label: '규제지역 주택 가산', value: spec.regulatedAdd }] : [];

  const prefs = [];
  if (ctx.income <= spec.prefIncomeCap) {
    if (s.age < spec.youthAgeUnder) prefs.push({ label: '저소득청년 우대', value: spec.youthPref });
    if (s.newlywed) prefs.push({ label: '신혼가구 우대', value: spec.newlywedPref });
    else if (s.newborn) prefs.push({ label: '신생아 출산 우대', value: spec.newbornPref });
  }
  if (s.children >= 2 && ctx.income <= spec.multiChildIncomeCap) {
    prefs.push({ label: '다자녀 우대', value: spec.multiChildPref[Math.min(3, s.children)] });
  }
  const { rate, items } = finalizeRate(baseRate, adds, prefs, spec.prefCap, 0);

  let graduation = { canGraduate: true, graduateNote: '' };
  if (s.age >= spec.graduatedAgeUnder) graduation = { canGraduate: false, graduateNote: '체증식은 만 40세 미만만 고를 수 있습니다.' };
  else if (term === 50) graduation = { canGraduate: false, graduateNote: '50년 만기는 체증식을 고를 수 없습니다.' };
  const isGraduated = usesGraduated(s, graduation);

  // 아파트는 방공제 없음 (HF 업무처리기준)
  const dtiIncome = borrowerKey ? s[borrowerKey] : ctx.income;
  const limits = [
    { label: '상품 한도', value: spec.limit },
    { label: ltvLabel(ctx), value: ctx.ltvAmount },
    { label: dtiLabel(isGraduated ? graduatedDtiNote(term) : ''), value: dtiMaxPrincipal(dtiIncome, s.debtMonthly, 0, rate, term, isGraduated) }
  ];
  const { principal, binding } = applyLimits(limits);

  const notes = [];
  if (borrowerKey) {
    notes.push(`${borrowerName(borrowerKey)}(연 ${manwon(s[borrowerKey])}) 명의로 신청해 신혼부부 1인 소득 특례를 적용했습니다. DTI는 ${borrowerName(borrowerKey)} 소득만으로 심사하고, 소득 조건이 있는 우대금리는 받을 수 없습니다.`);
    if (borrowerKey === 'salary2') notes.push(SPOUSE_AGE_NOTE);
  }
  if (term < s.term) notes.push(`만 ${s.age}세는 ${s.term}년 만기를 쓸 수 없어 ${term}년으로 계산했습니다.`);
  if (ctx.isCapital) notes.push(CAPITAL_MOVE_IN_NOTE);

  return eligibleLoan('bogeum', label, {
    notes,
    parts: [{ key: 'bogeum', label, principal, term, rate, baseRate, items, rateAfter: null, changeYear: 0 }],
    limits, binding, dtiIncome, borrowerKey, terms,
    ...graduation
  });
}

/**
 * 기금 대출(선순위) + 보금자리론(후순위) 혼합 심사 — 기금 대출을 한도까지 먼저 쓰고 남은 LTV·DTI를 보금자리로
 * 보금자리 LTV 에서 기금 대출은 원금(잔액)으로 뺌 — HF 가 사전심사하지 않은 디딤돌은 뺄 금액(잔액·채권최고액)이 미확인
 * @param s 상태
 * @param ctx 심사 공통 값
 * @param fund 기금 대출 결과 (신생아 특례 또는 디딤돌)
 * @param bogeum 보금자리론 결과
 * @return 상품 결과
 */
function evaluateMix(s, ctx, fund, bogeum) {
  const label = `${fund.type === 'newborn' ? '신생아 특례' : '디딤돌'} + 보금자리`;
  const reasons = [
    ...fund.reasons.map(r => `${fund.label}: ${r}`),
    ...bogeum.reasons.map(r => `보금자리론: ${r}`)
  ];
  if (reasons.length > 0) return ineligibleLoan('mix', label, reasons);

  const fundPart = fund.parts[0];
  const bogeumBase = bogeum.parts[0];
  // 체증식은 두 대출 모두 가능할 때만 — DTI 도 둘 다 체증식 기준
  const isGraduated = s.repayType === 'graduated' && fund.canGraduate && bogeum.canGraduate;
  const fundMonthly = fundPart.principal * dtiMonthlyPerPrincipal(fundPart.rate, fundPart.term, isGraduated);
  const limits = [
    { label: '보금자리 상품 한도', value: POLICY.bogeum.limit },
    { label: `${ltvLabel(ctx)} − 기금 대출`, value: ctx.ltvAmount - fundPart.principal },
    {
      label: dtiLabel(isGraduated ? `기금 대출 포함, ${graduatedDtiNote(bogeumBase.term)}` : '기금 대출 포함'),
      value: dtiMaxPrincipal(bogeum.dtiIncome, s.debtMonthly, fundMonthly, bogeumBase.rate, bogeumBase.term, isGraduated)
    }
  ];
  const { principal, binding } = applyLimits(limits);
  if (principal <= 0) {
    // 0 이하가 될 수 있는 건 LTV·DTI 둘뿐 (상품 한도는 양수 상수)
    const exhausted = binding.includes('DTI') ? '소득 기준(DTI)' : '집값 기준(LTV)';
    return ineligibleLoan('mix', label, [`${fund.label}만으로 ${exhausted} 한도를 다 써서 보금자리론을 더 받을 수 없음`]);
  }

  return eligibleLoan('mix', label, {
    notes: [
      ...new Set([...fund.notes, ...bogeum.notes.filter(n => n !== CAPITAL_MOVE_IN_NOTE)]),
      '기금 대출이 1순위, 보금자리론이 2순위 근저당입니다(한국주택금융공사 FAQ 464).',
      '은행에서 받은 기금 대출을 보금자리론 한도에서 대출 잔액으로 뺄지 채권최고액으로 뺄지는 한국주택금융공사에 확인해야 합니다. 채권최고액으로 빼면 보금자리론 몫이 줄어듭니다.'
    ],
    parts: [fundPart, { ...bogeumBase, principal }],
    limits, binding,
    dtiIncome: bogeum.dtiIncome,
    // 같은 집의 1·2순위는 같은 명의 — 기금 대출만 1인 소득 명의여도 그 사람이 주담대 명의자
    borrowerKey: bogeum.borrowerKey || fund.borrowerKey,
    terms: bogeum.terms,
    canGraduate: fund.canGraduate && bogeum.canGraduate,
    // 체증식이 안 되는 쪽의 사유 먼저, 둘 다 되면 기금 대출 조건 안내
    graduateNote: [fund, bogeum].find(p => !p.canGraduate)?.graduateNote ?? fund.graduateNote
  });
}

// 시중은행 금리유형 이름 (화면 선택지와 공유)
const BANK_RATE_TYPE_LABELS = {
  variable: '변동형',
  mixed: '혼합형(5년 고정 후 변동)',
  periodic: '주기형(5년마다 변경)',
  fixed: '순수 고정형'
};

/**
 * 스트레스 DSR 가산금리 계산 — 지역 기본값 × 금리유형·고정기간 비중별 반영 비율
 * @param s 상태
 * @param ctx 심사 공통 값
 * @param term 만기(년)
 * @return 가산금리(%p)
 */
function bankStressAdd(s, ctx, term) {
  const spec = POLICY.bank;
  const area = ctx.isCapital ? 'capital' : 'other';
  const base = spec.stressBase[area];
  if (s.bankRateType === 'variable') return base;
  if (s.bankRateType === 'fixed') return 0;
  const share = spec.fixedYears / term;
  const idx = spec.stressShareBrackets.findIndex(upper => share < upper);
  const ratios = spec.stressRatio[area][s.bankRateType];
  return Math.round(base * ratios[idx < 0 ? ratios.length - 1 : idx] * 1000) / 1000;
}

/**
 * 시중은행 주담대 심사 (DSR 40%, 스트레스 DSR 적용)
 * 방공제: 모기지보험(MCI)을 받아 주는 은행이 드물어 기본 적용 (2026.11 기준 5대 은행 중 하나은행만, 혼합형) [기사]
 * ponytail: 은행별 우대·신용점수·자체 상한 미반영 — 금리는 화면 입력값 사용
 * @param s 상태
 * @param ctx 심사 공통 값
 * @return 상품 결과
 */
function evaluateBank(s, ctx) {
  const spec = POLICY.bank;
  const label = '시중은행 주담대';
  const terms = ctx.isCapital ? spec.terms.filter(t => t <= spec.capitalMaxTerm) : spec.terms;
  const term = resolveTerm(terms, s.term);
  const rate = s.bankRate;
  const stressAdd = bankStressAdd(s, ctx, term);
  const stressRate = rate + stressAdd;
  const dsrRoom = spec.dsrCap * ctx.income / 12 - s.debtMonthly;
  const deduction = ctx.roomDeduction;
  const capLabel = ctx.isCapital ? '수도권·규제지역 주담대 상한 6억' : '생애최초 LTV 80% 대출 상한 6억';
  const limits = [
    { label: `${ltvLabel(ctx)} − 방공제`, value: ctx.ltvAmount - deduction },
    {
      label: dsrLabel(`심사용 금리 ${stressRate.toFixed(2)}%`),
      value: Math.floor(maxPrincipalForMonthly(dsrRoom, stressRate, term * 12))
    },
    { label: `${capLabel} − 방공제`, value: spec.loanCap - deduction }
  ];
  const { principal, binding } = applyLimits(limits);
  if (principal <= 0) return ineligibleLoan('bank', label, ['소득 대비 상환 여력(DSR)이 없음']);

  const rateTypeLabel = BANK_RATE_TYPE_LABELS[s.bankRateType];
  const stressNote = stressAdd > 0
    ? `${rateTypeLabel}은 한도를 심사할 때 ${stressAdd.toFixed(2)}%p를 더한 금리로 DSR을 계산합니다(스트레스 DSR).`
    : `${rateTypeLabel}은 스트레스 금리를 더하지 않고 DSR을 계산합니다.`;
  const notes = [
    `금리는 은행과 신용점수에 따라 달라 입력한 금리로 계산했습니다. ${stressNote}`,
    `방공제 ${manwon(deduction)}을 뺐습니다. 모기지보험(MCI)에 가입해 주는 은행이면 그만큼 더 받을 수 있습니다. 2026.11 기준 5대 은행 중 하나은행만 가능하고(혼합형), 우리·신한은행은 2027.1 실행분부터 다시 가능합니다(보도 기준).`,
    'KB국민은행은 2026.7.10부터 자체 기준으로 주담대를 최대 3억까지만 내줍니다(보도 기준).'
  ];
  if (!ctx.isCapital && s.bankRateType !== 'fixed') {
    notes.push(`수도권 밖 스트레스 가산 ${spec.stressBase.other}%p는 2026.12.31까지 적용되며, 2027년 기준은 아직 발표되지 않았습니다.`);
  }
  if (ctx.isCapital) notes.push(CAPITAL_MOVE_IN_NOTE);
  if (ctx.isCapital && s.term > spec.capitalMaxTerm) notes.push(`수도권·규제지역 주담대는 만기가 최장 ${spec.capitalMaxTerm}년입니다.`);

  return eligibleLoan('bank', label, {
    notes,
    parts: [{ key: 'bank', label, principal, term, rate, baseRate: rate, items: [], rateAfter: null, changeYear: 0 }],
    limits, binding, dtiIncome: ctx.income, borrowerKey: null,
    terms,
    canGraduate: false,
    graduateNote: '시중은행 주담대는 체증식을 계산하지 않습니다.'
  });
}

const LOAN_ORDER = ['newborn', 'didimdol', 'mix', 'bogeum', 'bank'];

/**
 * 상품별 대출 심사
 * @param s 상태
 * @return { ctx, products }
 */
function evaluateLoans(s) {
  // 2년 내 출산·입양 가구는 자녀 1명 이상 — 자녀 수 입력이 0이어도 신생아를 자녀로 셈
  const st = s.newborn && s.children < 1 ? { ...s, children: 1 } : s;
  const ctx = loanContext(st);
  const newborn = evaluateNewborn(st, ctx);
  const didimdol = evaluateDidim(st, ctx);
  const bogeum = evaluateBogeum(st, ctx);
  const fund = newborn.eligible ? newborn : didimdol;
  // 같은 집의 1·2순위 대출은 같은 명의로 봄 — 기금 대출 명의자가 정해졌으면 보금자리도 그 사람 기준으로 재심사
  // ponytail: 공동명의 등 예외는 미반영 (명의가 갈리면 한도가 커지는 쪽이라 보수적으로 막음)
  const mixBogeum = fund.borrowerKey && bogeum.borrowerKey && fund.borrowerKey !== bogeum.borrowerKey
    ? evaluateBogeum(st, ctx, fund.borrowerKey)
    : bogeum;
  // 혼합이 체증식이 아닌데 기금 대출 한도를 체증식 DTI 로 정했다면, 원리금균등 DTI 가 이미 넘쳐 보금자리 몫은 0 (따로 재심사 불필요)
  const mix = evaluateMix(st, ctx, fund, mixBogeum);
  const bank = evaluateBank(st, ctx);
  return { ctx, products: { newborn, didimdol, mix, bogeum, bank } };
}

/**
 * 신용대출 DSR 산정 월 상환액 계산 — 원금 ÷ 5년 + 이자 (일시상환 신용대출 산정 방식)
 * @param amount 신용대출 금액
 * @param rate 연 금리(%)
 * @return 월 상환액 (DSR 산정용)
 */
function creditDsrMonthly(amount, rate) {
  return amount / POLICY.credit.months + amount * rate / 100 / 12;
}

/**
 * 신용대출 가능액 계산 — 부부 각자 연소득 이내 + 각자 DSR 40% 안 + 1인 1억 (신용대출은 차주 한 사람 단위, 본인 소득·본인 부채)
 * 주담대·다른 대출 원리금은 주담대 명의자 한 사람의 부채로 봄
 * ponytail: 배우자 신용대출 심사에서 주담대가 빠지는 근거는 경험담뿐 (미확인), 기존 신용대출 잔액은 입력이 없어 미반영
 * @param s 상태
 * @param mortgageMonthly 주담대 월 상환액 (원리금균등 기준)
 * @param borrowerKey 주담대 명의자 ('salary1' | 'salary2')
 * @return { max, people: [{ key, max, binding }] }
 */
function evaluateCredit(s, mortgageMonthly, borrowerKey) {
  const spec = POLICY.credit;
  const people = ['salary1', 'salary2'].filter(key => s[key] > 0).map(key => {
    const load = key === borrowerKey ? mortgageMonthly + s.debtMonthly : 0;
    const room = POLICY.bank.dsrCap * s[key] / 12 - load;
    const { principal, binding } = applyLimits([
      { label: dsrLabel(), value: room > 0 ? room / creditDsrMonthly(1, s.creditRate) : 0 },
      { label: '연소득 이내', value: s[key] * spec.incomeMultiple },
      { label: '1인 1억 상한', value: spec.perPersonCap }
    ]);
    return { key, max: principal, binding };
  });
  return { max: people.reduce((sum, p) => sum + p.max, 0), people };
}

/**
 * 신용대출 사용액을 부부에게 배분 — 여력이 큰 사람부터
 * @param people evaluateCredit 의 people
 * @param used 쓸 신용대출 합계
 * @return people 에 사람별 used 를 더한 새 목록
 */
function allocateCredit(people, used) {
  let left = used;
  const usedBy = new Map();
  [...people].sort((a, b) => b.max - a.max).forEach(p => {
    const take = Math.min(left, p.max);
    usedBy.set(p.key, take);
    left -= take;
  });
  return people.map(p => ({ ...p, used: usedBy.get(p.key) }));
}

/**
 * 빌릴 돈에 맞춰 대출 구성 축소 — 금리 높은 대출부터 줄임
 * @param parts 대출 구성 (한도 기준)
 * @param need 빌려야 하는 돈
 * @return 줄인 대출 구성 (원금 0 인 대출은 뺌)
 */
function fitParts(parts, need) {
  let excess = parts.reduce((sum, p) => sum + p.principal, 0) - need;
  const cuts = new Map();
  [...parts].sort((a, b) => b.rate - a.rate).forEach(p => {
    const cut = Math.max(0, Math.min(excess, p.principal));
    cuts.set(p, cut);
    excess -= cut;
  });
  return parts.map(p => ({ ...p, principal: p.principal - cuts.get(p) })).filter(p => p.principal > 0);
}

// 원리금균등 기준 첫해 월 상환액 — 신용대출 DSR 심사용
const equalMonthly = (parts) => parts.reduce((sum, p) => sum + calcMonthlyPayment(p.principal, p.rate, p.term * 12), 0);
// 부족분이 이보다 작으면 살 수 있는 것으로 봄 (만 원 미만 오차)
const FEASIBLE_TOLERANCE = 1;

/**
 * 매수 총 소요자금 계산
 * @param s 상태
 * @return { applianceTotal, closingDetail, closingTotal, extraCostTotal, totalCost }
 */
function purchaseCosts(s) {
  const applianceTotal = s.appliances.reduce((sum, a) => sum + (a.checked ? a.price : 0), 0);
  const closingDetail = calculateClosingCosts(s.price, s.firstTimeTax, s.brokerVat);
  const closingTotal = closingDetail.totalClosing;
  const extraCostTotal = closingTotal + applianceTotal + s.interior;
  return { applianceTotal, closingDetail, closingTotal, extraCostTotal, totalCost: s.price + extraCostTotal };
}

/**
 * 상품 하나로 사는 자금 계획 — 보유 현금을 먼저 쓰고, 모자란 만큼 주담대(한도 안), 그래도 모자라면 신용대출
 * @param s 상태
 * @param product 상품 결과 (대상이 아니면 주담대 없이 계산)
 * @param totalCost 총 소요자금
 * @return { type, borrowerKey, parts, mortgage, rate, credit, shortfall, cashNeeded, isFeasible, blendedRate }
 *   credit: { max, used, people } — max 는 주담대를 한도까지 받을 때 기준
 *   cashNeeded: 주담대·신용대출을 최대로 받을 때 필요한 현금
 */
function planFunding(s, product, totalCost) {
  const fullParts = product.eligible ? product.parts.filter(p => p.principal > 0) : [];
  const fullMortgage = fullParts.reduce((sum, p) => sum + p.principal, 0);
  const borrowerKey = product.borrowerKey || (s.salary1 > 0 ? 'salary1' : 'salary2');
  // 신용대출은 주담대를 한도까지 쓴 뒤에만 필요하므로 한도 기준 상환액으로 여력 계산
  const credit = evaluateCredit(s, equalMonthly(fullParts), borrowerKey);
  const need = Math.max(0, totalCost - s.cash);
  const parts = fitParts(fullParts, need);
  const mortgage = parts.reduce((sum, p) => sum + p.principal, 0);
  const creditUsed = Math.min(Math.max(0, need - mortgage), credit.max);
  const shortfall = Math.max(0, need - mortgage - creditUsed);
  const mortgageInterest = parts.reduce((sum, p) => sum + p.principal * p.rate, 0);
  const borrowed = mortgage + creditUsed;
  return {
    type: product.type, borrowerKey, parts, mortgage,
    rate: mortgage > 0 ? mortgageInterest / mortgage : null,
    credit: { max: credit.max, used: creditUsed, people: allocateCredit(credit.people, creditUsed) },
    shortfall,
    cashNeeded: Math.max(0, totalCost - fullMortgage - credit.max),
    isFeasible: shortfall < FEASIBLE_TOLERANCE,
    // 첫해 이자 ÷ 빌린 돈 — 살 수 있는 조합끼리는 빌리는 총액이 같아 이자 부담 비교가 됨
    blendedRate: borrowed > 0 ? (mortgageInterest + creditUsed * s.creditRate) / borrowed : 0
  };
}

/**
 * 추천 — 살 수 있는 조합 중 첫해 이자가 가장 적은 것, 없으면 부족분이 가장 작은 것
 * @param plans 상품별 자금 계획 (대출 가능한 상품만)
 * @param products 상품 결과 묶음
 * @param need 빌려야 하는 돈
 * @param creditOnly 주담대 없이 현금 + 신용대출로 사는 계획
 * @return { recommended, alternative, cheaper, isFeasible, creditOnly } — 상품 키 또는 null
 *   alternative: 추천이 신용대출을 쓸 때, 신용대출 없이 되는 것 중 최선
 *   cheaper: 주담대 금리는 추천보다 낮지만 현금이 모자란 상품
 *   creditOnly: 주담대 상품으로는 안 되고 신용대출만으로 될 때 그 계획 (아니면 null)
 */
function recommendPlan(plans, products, need, creditOnly) {
  const list = LOAN_ORDER.map(k => plans[k]).filter(Boolean);
  const byInterest = (a, b) => a.blendedRate - b.blendedRate;
  const feasible = list.filter(p => p.isFeasible);
  if (feasible.length === 0) {
    // 주담대 계획은 신용대출만 쓰는 계획보다 늘 더 많이 빌림 — 신용대출만으로 되는 건 받을 주담대가 없을 때뿐
    if (need > 0 && creditOnly.isFeasible) {
      return { recommended: null, alternative: null, cheaper: null, isFeasible: true, creditOnly };
    }
    const closest = [...list].sort((a, b) => a.shortfall - b.shortfall || byInterest(a, b))[0];
    return { recommended: closest ? closest.type : null, alternative: null, cheaper: null, isFeasible: need <= 0, creditOnly: null };
  }
  const best = [...feasible].sort(byInterest)[0];
  const noCredit = best.credit.used > 0 ? feasible.filter(p => p.credit.used === 0).sort(byInterest)[0] : null;
  const lowest = [...list].sort((a, b) => products[a.type].rate - products[b.type].rate)[0];
  const isCheaper = !lowest.isFeasible && products[lowest.type].rate < products[best.type].rate;
  return {
    recommended: best.type,
    alternative: noCredit ? noCredit.type : null,
    cheaper: isCheaper ? lowest.type : null,
    isFeasible: true,
    creditOnly: null
  };
}

// 주담대 없는 자금 계획용 빈 상품
const NO_MORTGAGE = { type: null, eligible: false, parts: [], borrowerKey: null };

/**
 * 상품별 자금 계획과 추천 계산 — 최고 매매가 탐색에도 씀
 * @param s 상태
 * @return { costs, loans, plans, need, advice }
 */
function planPurchase(s) {
  const costs = purchaseCosts(s);
  const loans = evaluateLoans(s);
  const plans = {};
  LOAN_ORDER.forEach(type => {
    const product = loans.products[type];
    if (product.eligible && product.principal > 0) plans[type] = planFunding(s, product, costs.totalCost);
  });
  const need = Math.max(0, costs.totalCost - s.cash);
  const creditOnly = planFunding(s, NO_MORTGAGE, costs.totalCost);
  return { costs, loans, plans, need, advice: recommendPlan(plans, loans.products, need, creditOnly) };
}

// 매매가 입력 범위 (만 원) — 화면 입력·공유 링크 보정·최고 매매가 탐색 공용
const PRICE_RANGE = { min: 10000, max: 90000, step: 100 };

/**
 * 보유 현금으로 살 수 있는 최고 매매가 탐색 (입력 범위 안, 100만 원 단위)
 * ponytail: 위에서부터 차례로 확인 — 느려지면 이분 탐색 (가격이 낮을수록 가능해지는 단조 관계)
 * @param s 상태
 * @return 매매가 (범위 최솟값도 안 되면 null)
 */
function findAffordablePrice(s) {
  for (let price = PRICE_RANGE.max; price >= PRICE_RANGE.min; price -= PRICE_RANGE.step) {
    if (planPurchase({ ...s, price }).advice.isFeasible) return price;
  }
  return null;
}

/**
 * 상태로부터 전체 지표 계산
 * @param s 상태
 * @return 지표 묶음
 */
function computeMetrics(s) {
  const { costs, loans, plans, need, advice } = planPurchase(s);
  const selected = loans.products[s.loanType] || loans.products.didimdol;
  const plan = plans[selected.type] || planFunding(s, selected, costs.totalCost);
  const parts = plan.parts;
  const isGraduated = s.repayType === 'graduated' && selected.canGraduate && parts.length > 0;
  const toSchedules = (graduated) => parts.map(p => buildLoanSchedule({
    principal: p.principal, years: p.term, rate: p.rate,
    rateAfter: p.rateAfter, changeYear: p.changeYear, graduated
  }));
  const schedules = toSchedules(isGraduated);
  const equalSchedules = isGraduated ? toSchedules(false) : schedules;
  const monthlyAt = (list, year) => list.reduce((sum, sc) => sum + (sc.monthlyByYear[year] || 0), 0);

  const mortgageTotal = plan.mortgage;
  const maxTerm = parts.reduce((max, p) => Math.max(max, p.term), 0);
  const mortgageYear1Monthly = monthlyAt(schedules, 1);
  const mortgageYear5Monthly = monthlyAt(schedules, 5);
  const mortgageYear6Monthly = monthlyAt(schedules, 6);
  const equalMortgageYear1 = monthlyAt(equalSchedules, 1);

  const credit = plan.credit;
  const creditMonthly = calcMonthlyPayment(credit.used, s.creditRate, POLICY.credit.months);
  const creditTotalInterest = Math.max(0, creditMonthly * POLICY.credit.months - credit.used);
  const totalInterest = schedules.reduce((sum, sc) => sum + sc.totalInterest, 0) + creditTotalInterest;

  // 심사 지표 — DTI: (주담대 + 다른 대출) ÷ 심사 소득, DSR: 신용대출까지 포함 ÷ 부부합산 소득
  // DTI 주담대 상환액은 한도 산정과 같은 식 (체증식은 처음 금리로 첫 10년 평균), 신용대출 DSR 은 원금 ÷ 5년 + 이자
  // ponytail: DTI 는 다른 대출의 이자만 보지만 입력이 원리금이라 원리금 전체로 보수적으로 계산
  const dtiMortgageMonthly = parts.reduce((sum, p) => sum + p.principal * dtiMonthlyPerPrincipal(p.rate, p.term, isGraduated), 0);
  const dtiIncome = selected.dtiIncome || loans.ctx.income;
  const dti = dtiIncome > 0 ? (dtiMortgageMonthly + s.debtMonthly) * 12 / dtiIncome : null;
  const dsr = loans.ctx.income > 0
    ? (equalMortgageYear1 + s.debtMonthly + creditDsrMonthly(credit.used, s.creditRate)) * 12 / loans.ctx.income
    : null;

  const net1 = estimateNetMonthly(s.salary1);
  const net2 = estimateNetMonthly(s.salary2);

  return {
    ...costs,
    loans, plans, advice, selected, plan, parts, schedules, maxTerm,
    need, cashUsed: Math.min(s.cash, costs.totalCost),
    mortgageTotal, credit, creditMonthly,
    shortfall: plan.shortfall, cashNeeded: plan.cashNeeded,
    affordablePrice: findAffordablePrice(s),
    isGraduated, equalFirst5Monthly: equalMortgageYear1 + creditMonthly,
    mortgageYear1Monthly, mortgageYear5Monthly, mortgageYear6Monthly,
    monthlyFirstYearTotal: mortgageYear1Monthly + creditMonthly,
    monthlyYear5Total: mortgageYear5Monthly + creditMonthly,
    monthlyAfter5: mortgageYear6Monthly,
    initialMonthlySaving: Math.max(0, equalMortgageYear1 - mortgageYear1Monthly),
    totalInterest, dti, dsr,
    net1, net2, netIncome: net1 + net2
  };
}

const CUSTOM_APPLIANCE_LIMIT = { count: 10, nameLength: 20, price: 1000 };

/**
 * 가전 이름 정리 — 제어 문자는 공백으로, 방향 제어 문자는 제거 후 길이 제한
 * @param name 원본 이름
 * @return 정리된 이름 (빈 문자열이면 무효)
 */
function sanitizeApplianceName(name) {
  return String(name)
    .replace(/[‪-‮⁦-⁩‎‏]/g, '')
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CUSTOM_APPLIANCE_LIMIT.nameLength);
}

// 공유 링크 — 기본값과 다른 항목만 짧은 키로 담음 (기본값을 바꾸면 생략된 항목의 의미도 바뀜)
// [짧은 키, 최솟값, 최댓값, 정수 여부] — 화면 입력 보정에도 같은 범위 사용
const SHARE_NUM_KEYS = {
  price: ['p', PRICE_RANGE.min, PRICE_RANGE.max],
  interior: ['i', 0, 5000],
  cash: ['cs', 0, 200000],
  creditRate: ['cr', 3.5, 8.0],
  bankRate: ['kr', 3.0, 7.0],
  salary1: ['s1', 0, 30000],
  salary2: ['s2', 0, 30000],
  age: ['ag', 19, 70, true],
  children: ['k', 0, 3, true],
  netAsset: ['na', 0, 200000],
  debtMonthly: ['dm', 0, 1000]
};
const SHARE_BOOL_KEYS = { firstTimeTax: 'ft', brokerVat: 'bv', newlywed: 'nw', newborn: 'nb' };
// 선택지 항목: [짧은 키, { 상태값: 코드 }] — 숫자 상태값(만기·청약)은 복원할 때 숫자로 되돌림
const SHARE_CHOICE_KEYS = {
  loanType: ['t', { didimdol: 'd', mix: 'm', bogeum: 'b', newborn: 'n', bank: 'k' }],
  region: ['rg', {
    seoul: 's', regulated: 'r', capital: 'c', capitalMid: 'c2', capitalOuter: 'c3', sejong: 'sj', metro: 'mt', other: 'o'
  }],
  fundRateType: ['rt', { variable: 'v', fiveYear: '5', tenYear: 't', fixed: 'f' }],
  bankRateType: ['bt', { variable: 'v', mixed: 'm', periodic: 'p', fixed: 'f' }],
  repayType: ['r', { equal: 'e', graduated: 'g' }],
  term: ['y', { 10: '10', 15: '15', 20: '20', 30: '30', 40: '40', 50: '50' }],
  subscription: ['sb', { 0: '0', 5: '5', 10: '10', 15: '15' }]
};
const APPLIANCE_PRICE_MAX = 1000;
// 공유 링크 버전 — 표시가 없는 링크는 2026.12 이전 링크로 보고, 링크에 없는 항목을 당시 기본값으로 채움
const SHARE_VERSION = '2';
const LEGACY_LINK_DEFAULTS = { loanType: 'mix', creditRate: 4.7 };
// 예전 링크에만 있던 키 — dr·br 금리, cp 수도권 여부, c 신용대출 금액 (지금은 자동 계산이라 무시)
const LEGACY_ONLY_KEYS = ['dr', 'br', 'cp', 'c'];

/**
 * 상태를 공유용 쿼리 문자열로 변환 (기본값과 같은 항목 생략)
 * @param s 현재 상태
 * @param defaults 기본 상태
 * @return 쿼리 문자열 ('?' 제외, 전부 기본값이면 빈 문자열)
 */
function encodeShareQuery(s, defaults) {
  const p = new URLSearchParams();
  Object.entries(SHARE_NUM_KEYS).forEach(([key, [short]]) => {
    if (s[key] !== defaults[key]) p.set(short, String(s[key]));
  });
  Object.entries(SHARE_CHOICE_KEYS).forEach(([key, [short, codes]]) => {
    if (s[key] !== defaults[key] && codes[s[key]] !== undefined) p.set(short, codes[s[key]]);
  });
  Object.entries(SHARE_BOOL_KEYS).forEach(([key, short]) => {
    if (s[key] !== defaults[key]) p.set(short, s[key] ? '1' : '0');
  });

  // 기본 가전: 바뀐 품목만 "[-]id[_금액]" ('-' = 체크 해제)
  const tokens = defaults.appliances.flatMap(def => {
    const cur = s.appliances.find(a => a.id === def.id);
    if (!cur || (cur.checked === def.checked && cur.price === def.price)) return [];
    return [`${cur.checked ? '' : '-'}${def.id}${cur.price !== def.price ? `_${cur.price}` : ''}`];
  });
  if (tokens.length > 0) p.set('a', tokens.join('.'));

  // 직접 추가 가전: 항목마다 "[-]금액_이름"
  s.appliances.filter(a => a.custom).forEach(a => {
    p.append('x', `${a.checked ? '' : '-'}${a.price}_${a.name}`);
  });
  if ([...p.keys()].length > 0) p.set('v', SHARE_VERSION);
  return p.toString();
}

/**
 * 공유용 쿼리 문자열에서 상태 복원 (외부 입력 — 범위 밖은 보정, 형식이 틀린 항목은 무시)
 * @param search 쿼리 문자열
 * @param defaults 기본 상태 (변경하지 않음)
 * @return 새 상태
 */
function decodeShareQuery(search, defaults) {
  const p = new URLSearchParams(search);
  const shareKeys = [
    ...Object.values(SHARE_NUM_KEYS).map(([short]) => short),
    ...Object.values(SHARE_CHOICE_KEYS).map(([short]) => short),
    ...Object.values(SHARE_BOOL_KEYS), 'a', 'x', ...LEGACY_ONLY_KEYS
  ];
  const isLegacy = !p.has('v') && shareKeys.some(k => p.has(k));
  const next = { ...defaults, ...(isLegacy ? LEGACY_LINK_DEFAULTS : {}) };

  Object.entries(SHARE_NUM_KEYS).forEach(([key, [short, min, max, isInt]]) => {
    const raw = p.get(short);
    const val = Number(raw);
    if (raw === null || raw.trim() === '' || !Number.isFinite(val)) return;
    const clamped = Math.min(max, Math.max(min, val));
    next[key] = isInt ? Math.round(clamped) : clamped;
  });
  Object.entries(SHARE_CHOICE_KEYS).forEach(([key, [short, codes]]) => {
    const value = Object.keys(codes).find(k => codes[k] === p.get(short));
    if (value === undefined) return;
    next[key] = typeof defaults[key] === 'number' ? Number(value) : value;
  });
  Object.entries(SHARE_BOOL_KEYS).forEach(([key, short]) => {
    if (p.has(short)) next[key] = p.get(short) === '1';
  });
  // 예전 링크의 '수도권·규제지역' 체크 해제(cp=0)는 지방으로 복원
  if (!p.has('rg') && p.get('cp') === '0') next.region = 'other';

  const overrides = new Map();
  (p.get('a') || '').split('.').forEach(token => {
    const m = /^(-?)([a-z]+)(?:_(.*))?$/.exec(token);
    if (m) overrides.set(m[2], { checked: m[1] !== '-', price: m[3] });
  });
  const base = defaults.appliances.map(def => {
    const o = overrides.get(def.id);
    if (!o) return { ...def };
    const price = Number(o.price);
    const isValidPrice = o.price !== undefined && o.price !== '' && Number.isFinite(price);
    return {
      ...def,
      checked: o.checked,
      price: isValidPrice ? Math.min(APPLIANCE_PRICE_MAX, Math.max(0, price)) : def.price
    };
  });

  const customs = p.getAll('x')
    .map(raw => /^(-?)(\d+(?:\.\d+)?)_([\s\S]*)$/.exec(raw))
    .filter(m => m && sanitizeApplianceName(m[3]) !== '')
    .slice(0, CUSTOM_APPLIANCE_LIMIT.count)
    .map((m, idx) => ({
      id: `c${idx}`,
      name: sanitizeApplianceName(m[3]),
      price: Math.min(CUSTOM_APPLIANCE_LIMIT.price, Number(m[2])),
      checked: m[1] !== '-',
      custom: true
    }));

  next.appliances = [...base, ...customs];
  return next;
}

if (typeof module !== 'undefined') {
  module.exports = {
    POLICY, estimateNetMonthly, calculateClosingCosts, formatManwon,
    calcMonthlyPayment, calcRemainingPrincipal, buildLoanSchedule, maxPrincipalForMonthly,
    evaluateLoans, computeMetrics,
    CUSTOM_APPLIANCE_LIMIT, sanitizeApplianceName, encodeShareQuery, decodeShareQuery
  };
}

