// 계산 로직 (DOM 의존 없음 — 브라우저 전역 + node 테스트 겸용)
// 금액 단위는 전부 만 원, 금리는 연 %

// 정책 기준값 — 정책이 바뀌면 여기만 수정
// 근거: 주택도시기금 상품 페이지·공지, 한국주택금융공사 보도자료·FAQ, 금융위원회 보도자료 (2026.12.8 조회)
// [기사] 표시 값은 공식 원문을 찾지 못하고 언론 보도·블로그로만 확인
// 전제: 부부 모두 무주택인 생애최초 구입, 전용 85㎡ 이하 아파트
const POLICY = {
  asOf: '2026.12',
  dtiCap: 0.6,                                                 // 디딤돌·보금자리 DTI 60%
  // 지역: seoul 서울(전역 규제지역) / regulated 경기 규제지역 15곳 / capital 그 외 수도권 / other 수도권 밖
  ltvFirstTime: { seoul: 0.7, regulated: 0.7, capital: 0.7, other: 0.8 },  // 생애최초 LTV — 수도권·규제지역 70% (2025.6.28 계약분~)

  // 주택도시기금 구입자금 (디딤돌·신혼부부전용·신생아 특례) 공통
  fund: {
    netAssetCap: 51100,                       // 부부합산 순자산 5.11억 (2026.1.1 접수분~)
    terms: [10, 15, 20, 30],                  // 40년 이상 없음
    localDiscount: 0.2,                       // 수도권 밖 주택은 표 금리 −0.2%p
    // 수도권 아파트 방공제(최우선변제 소액임차보증금) 의무 (2024.12.2~), 신생아 특례는 제외
    // 금액: 주택임대차보호법 시행령(2023.2.21) 서울 5,500만·과밀억제권역 4,800만 [기사]
    // 경기 규제지역 15곳은 과밀억제권역·용인·화성이라 4,800만. ponytail: 그 외 수도권 중 2,800·2,500만 지역도 4,800만으로 근사(보수적)
    roomDeduction: { seoul: 5500, regulated: 4800, capital: 4800, other: 0 },
    roomDeductionExempt: { income: 4000, price: 30000 },       // 연소득 4천 이하 + 3억 이하 주택은 제외
    rateTypeAdd: { variable: 0, fiveYear: 0.1, tenYear: 0.2, fixed: 0.3 }, // 표 금리는 변동(국토부 고시) 기준
    tenYearOnTenTermAdd: 0.3,                 // 10년 고정 후 변동을 만기 10년으로 고르면 0.3%p
    subscriptionPref: { 0: 0, 5: 0.3, 10: 0.4, 15: 0.5 },     // 청약저축 5·10·15년(60·120·180회) 이상
    graduatedAgeUnder: 40                     // 체증식: 만 40세 미만 + 순수 고정금리만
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
    afterSpecialAdd: 0.75,                    // 8.5천 이하: 신혼전용 최저 2.55 − 특례 최저 1.80 만큼 가산
    highIncomeFloorAdd: 0.2,                  // 1.3억 초과: 특례금리 + 0.2%p 가 하한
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
    // 수도권·규제지역 주담대 최대 6억 (15억 이하 주택). 수도권 밖은 생애최초 LTV 80% 적용 시 6억
    // ponytail: 수도권 밖 6억은 2022.8 도입값 — 이후 변경 근거를 찾지 못해 유지
    loanCap: 60000,
    dsrCap: 0.4,                              // 은행권 DSR 40%
    // 스트레스 DSR 가산금리 (변동형) — 수도권·규제지역 3.0%p (2025.10.16~), 수도권 밖 0.75%p (2026.12.31까지)
    stressBase: { seoul: 3.0, regulated: 3.0, capital: 3.0, other: 0.75 },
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
    months: 60,                               // 5년 원리금균등 상환 가정 (DSR 산정 만기도 5년)
    incomeMultiple: 1                         // 신용대출 한도 연소득 이내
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

// 체증식 근사: 원금 상환액이 매월 같은 비율로 늘고, 연 증가율은 대출 금리 + 2%p
// 원금이 금리보다 빨리 늘어야 월 원리금이 만기까지 커짐 (HF 정의: 매월 상환하는 원금과 이자의 합계가 증가)
// ponytail: 기금·HF 실제 체증 산식은 공개 자료를 찾지 못함 — 30·40년만 계산 지원, 산식을 확인하면 교체
const GRADUATED_TERMS = [30, 40];
const GRADUATED_SPREAD = 2;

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

  const growth = graduated ? (Math.max(rate, rateAfter ?? rate) + GRADUATED_SPREAD) / 100 : 0;
  const monthlyGrowth = Math.pow(1 + growth, 1 / 12) - 1;
  const firstPrincipal = monthlyGrowth > 0
    ? principal * monthlyGrowth / (Math.pow(1 + monthlyGrowth, totalMonths) - 1)
    : 0;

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
      let principalPaid;
      if (graduated) {
        principalPaid = firstPrincipal * Math.pow(1 + monthlyGrowth, monthIdx - 1);
      } else {
        if (annualRate !== paymentRate) {
          payment = calcMonthlyPayment(balance, annualRate, totalMonths - monthIdx + 1);
          paymentRate = annualRate;
        }
        principalPaid = payment - interest;
      }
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
 * @return 최대 원금
 */
function dtiMaxPrincipal(income, debtMonthly, otherMortgageMonthly, rate, term) {
  const room = POLICY.dtiCap * income / 12 - debtMonthly - otherMortgageMonthly;
  return Math.floor(maxPrincipalForMonthly(room, rate, term * 12));
}

/**
 * 심사 공통 값 계산
 * @param s 상태
 * @return { income, ltvRate, ltvAmount }
 */
function loanContext(s) {
  const ltvRate = POLICY.ltvFirstTime[s.region];
  return {
    income: s.salary1 + s.salary2,
    ltvRate,
    ltvAmount: Math.floor(s.price * ltvRate)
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
function fundGraduation(s, term, isFixedRate) {
  if (s.age >= POLICY.fund.graduatedAgeUnder) return { canGraduate: false, graduateNote: '체증식은 만 40세 미만만 가능' };
  if (!isFixedRate) return { canGraduate: false, graduateNote: '기금 대출 체증식은 순수 고정금리만 가능' };
  if (!GRADUATED_TERMS.includes(term)) return { canGraduate: false, graduateNote: '체증식은 30년 만기만 계산 지원' };
  return { canGraduate: true, graduateNote: '' };
}

/**
 * 수도권 아파트 방공제 금액 계산 (디딤돌·신혼부부전용)
 */
function fundRoomDeduction(s, income) {
  const ex = POLICY.fund.roomDeductionExempt;
  if (income <= ex.income && s.price <= ex.price) return 0;
  return POLICY.fund.roomDeduction[s.region];
}

// 전입·실거주 의무 안내 (기금 대출 / 수도권·규제지역 주담대)
const FUND_MOVE_IN_NOTE = `대출 후 ${POLICY.fundMoveIn.months}개월 안에 전입하고 ${POLICY.fundMoveIn.residenceYears}년 이상 실거주해야 함 (어기면 대출 회수)`;
// 나이 입력은 본인 것뿐이라 배우자 명의 신청이면 안내
const SPOUSE_AGE_NOTE = '나이 조건(만기·체증식)은 본인 나이로 계산 — 배우자 나이가 다르면 결과가 달라질 수 있음';
const CAPITAL_MOVE_IN_NOTE = `수도권·규제지역은 대출 후 ${POLICY.bank.moveInMonths}개월 안에 전입해야 함`;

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
        ? `부부합산 연소득 ${manwon(spec.incomeCap)} 초과, 1인 ${manwon(spec.singleIncomeCap)} 이하인 신청인도 없음`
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
  if (s.region === 'other') adds.push({ label: '수도권 밖 주택', value: -POLICY.fund.localDiscount });

  const prefs = [];
  const childPref = spec.childPref[Math.min(3, s.children)];
  const firstTimePref = isNewlywed ? 0 : spec.firstTimePref;
  if (childPref >= firstTimePref && childPref > 0) prefs.push({ label: `자녀 ${s.children >= 3 ? '3명 이상' : `${s.children}명`} 우대`, value: childPref });
  else if (firstTimePref > 0) prefs.push({ label: '생애최초 우대', value: firstTimePref });
  const subPref = POLICY.fund.subscriptionPref[s.subscription] || 0;
  if (subPref > 0) prefs.push({ label: `청약저축 ${s.subscription}년 이상 우대`, value: subPref });
  const prefCap = s.children >= 3 ? spec.prefCap.threeChildren : spec.prefCap.base;
  const { rate, items } = finalizeRate(baseRate, adds, prefs, prefCap, spec.minRate);

  const deduction = fundRoomDeduction(s, ctx.income);
  const dtiIncome = borrowerKey ? s[borrowerKey] : ctx.income;
  const limits = [
    { label: '상품 한도', value: isNewlywed ? spec.limit : spec.limit[isMultiChild ? 'multiChild' : 'base'] },
    { label: `LTV ${percent(ctx.ltvRate)}${deduction > 0 ? ' − 방공제' : ''}`, value: ctx.ltvAmount - deduction },
    { label: `DTI ${percent(POLICY.dtiCap)}`, value: dtiMaxPrincipal(dtiIncome, s.debtMonthly, 0, rate, term) }
  ];
  const { principal, binding } = applyLimits(limits);

  const notes = [];
  if (borrowerKey) {
    notes.push(`${borrowerName(borrowerKey)}(연 ${manwon(s[borrowerKey])}) 명의로 신청 — 신혼 1인 소득 기준. 금리 +${spec.singleIncomeAdd}%p, DTI는 ${borrowerName(borrowerKey)} 소득만으로 심사. 매매계약자와 대출신청인이 같아야 함`);
    if (borrowerKey === 'salary2') notes.push(SPOUSE_AGE_NOTE);
  }
  if (deduction > 0) notes.push(`수도권 아파트 방공제 ${manwon(deduction)} 차감 (최우선변제 소액임차보증금)`);
  if (s.term > Math.max(...POLICY.fund.terms)) notes.push('기금 대출은 최장 30년');
  notes.push(FUND_MOVE_IN_NOTE);

  return eligibleLoan('didimdol', label, {
    notes,
    parts: [{ key: 'fund', label, principal, term, rate, baseRate, items, rateAfter: null, changeYear: 0 }],
    limits, binding, dtiIncome, borrowerKey,
    terms: POLICY.fund.terms,
    ...fundGraduation(s, term, s.fundRateType === 'fixed')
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
  if (!s.newborn) return ineligibleLoan('newborn', label, ['2년 내 출산·입양 가구만 대상']);

  const isDual = s.salary1 > 0 && s.salary2 > 0;
  if (isDual && (ctx.income > spec.dualIncomeCap || Math.max(s.salary1, s.salary2) > spec.incomeCap)) {
    reasons.push(`맞벌이 부부합산 ${formatManwon(spec.dualIncomeCap, false)} 또는 1인 ${formatManwon(spec.incomeCap, false)} 초과`);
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
  const adds = s.region === 'other' ? [{ label: '수도권 밖 주택', value: -POLICY.fund.localDiscount }] : [];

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
  if (ctx.income <= spec.afterSpecialIncomeCap) {
    rateAfter = rate + spec.afterSpecialAdd;
  } else {
    // 시중 주담대 금리 연동 — 화면의 시중은행 금리로 근사. 하한: 1.3억 이하는 8.5천 이하 종료 후 최고금리, 초과는 특례 + 0.2%p
    const floor = ctx.income <= spec.incomeCap
      ? table[bracketIndex(spec.brackets, spec.afterSpecialIncomeCap)] + spec.afterSpecialAdd
      : rate + spec.highIncomeFloorAdd;
    rateAfter = Math.max(floor, s.bankRate);
  }
  rateAfter = Math.round(rateAfter * 100) / 100;

  const limits = [
    { label: '상품 한도', value: spec.limit },
    { label: `LTV ${percent(ctx.ltvRate)}`, value: ctx.ltvAmount },
    { label: `DTI ${percent(POLICY.dtiCap)}`, value: dtiMaxPrincipal(ctx.income, s.debtMonthly, 0, rate, term) }
  ];
  const { principal, binding } = applyLimits(limits);
  const notes = [
    `특례금리는 ${spec.specialYears}년간 적용, 6년 차부터 연 ${rateAfter.toFixed(2)}%로 오름${ctx.income > spec.afterSpecialIncomeCap ? ' (시중은행 금리 연동 — 입력한 시중은행 금리로 근사)' : ''}. 기간 중 추가 출산 1명당 5년 연장(최장 20년)`
  ];
  if (s.term > Math.max(...POLICY.fund.terms)) notes.push('기금 대출은 최장 30년');
  notes.push(FUND_MOVE_IN_NOTE);

  return eligibleLoan('newborn', label, {
    notes,
    parts: [{ key: 'fund', label, principal, term, rate, baseRate, items, rateAfter, changeYear: spec.specialYears }],
    limits, binding, dtiIncome: ctx.income, borrowerKey: null,
    terms: POLICY.fund.terms,
    ...fundGraduation(s, term, true)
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
        ? `부부합산 연소득 ${manwon(incomeCap)} 초과, 1인 ${manwon(spec.singleIncomeCap)} 이하인 신청인도 없음`
        : `부부합산 연소득 ${manwon(incomeCap)} 초과`);
    }
  }
  if (reasons.length > 0) return ineligibleLoan('bogeum', label, reasons);

  const terms = spec.terms.filter(t => isBogeumTermAllowed(s, t));
  const term = resolveTerm(terms, s.term);
  const baseRate = spec.rates[term];
  const isRegulated = s.region === 'seoul' || s.region === 'regulated';
  const adds = isRegulated ? [{ label: '규제지역 주택 가산', value: spec.regulatedAdd }] : [];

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

  const dtiIncome = borrowerKey ? s[borrowerKey] : ctx.income;
  const limits = [
    { label: '상품 한도', value: spec.limit },
    { label: `LTV ${percent(ctx.ltvRate)}`, value: ctx.ltvAmount },
    { label: `DTI ${percent(POLICY.dtiCap)}`, value: dtiMaxPrincipal(dtiIncome, s.debtMonthly, 0, rate, term) }
  ];
  const { principal, binding } = applyLimits(limits);

  const notes = [];
  if (borrowerKey) {
    notes.push(`${borrowerName(borrowerKey)}(연 ${manwon(s[borrowerKey])}) 명의로 신청 — 신혼 1인 소득 특례. DTI는 ${borrowerName(borrowerKey)} 소득만으로 심사, 소득 조건이 걸린 우대금리는 받지 못함`);
    if (borrowerKey === 'salary2') notes.push(SPOUSE_AGE_NOTE);
  }
  if (term < s.term) notes.push(`만 ${s.age}세는 ${s.term}년 만기 불가 — ${term}년으로 계산`);
  if (s.region !== 'other') notes.push(CAPITAL_MOVE_IN_NOTE);

  let graduation = { canGraduate: true, graduateNote: '' };
  if (s.age >= spec.graduatedAgeUnder) graduation = { canGraduate: false, graduateNote: '체증식은 만 40세 미만만 가능' };
  else if (term === 50) graduation = { canGraduate: false, graduateNote: '50년 만기는 체증식 불가' };
  else if (!GRADUATED_TERMS.includes(term)) graduation = { canGraduate: false, graduateNote: '체증식은 30·40년 만기만 계산 지원' };

  return eligibleLoan('bogeum', label, {
    notes,
    parts: [{ key: 'bogeum', label, principal, term, rate, baseRate, items, rateAfter: null, changeYear: 0 }],
    limits, binding, dtiIncome, borrowerKey, terms,
    ...graduation
  });
}

/**
 * 기금 대출(선순위) + 보금자리론(후순위) 혼합 심사 — 기금 대출을 한도까지 먼저 쓰고 남은 LTV·DTI를 보금자리로
 * ponytail: 보금자리 쪽 방공제 적용 여부는 공식 근거가 없어 미반영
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
  const fundMonthly = calcMonthlyPayment(fundPart.principal, fundPart.rate, fundPart.term * 12);
  const limits = [
    { label: '보금자리 상품 한도', value: POLICY.bogeum.limit },
    { label: `LTV ${percent(ctx.ltvRate)} − 기금 대출`, value: ctx.ltvAmount - fundPart.principal },
    {
      label: `DTI ${percent(POLICY.dtiCap)} (기금 대출 포함)`,
      value: dtiMaxPrincipal(bogeum.dtiIncome, s.debtMonthly, fundMonthly, bogeumBase.rate, bogeumBase.term)
    }
  ];
  const { principal, binding } = applyLimits(limits);
  if (principal <= 0) {
    return ineligibleLoan('mix', label, [`${fund.label}만으로 ${binding} 여력을 다 써서 보금자리를 더할 수 없음`]);
  }

  return eligibleLoan('mix', label, {
    notes: [...new Set([...fund.notes, ...bogeum.notes.filter(n => n !== CAPITAL_MOVE_IN_NOTE)]), '기금 대출이 1순위, 보금자리론이 2순위 근저당 (HF FAQ 464)'],
    parts: [fundPart, { ...bogeumBase, principal }],
    limits, binding,
    dtiIncome: bogeum.dtiIncome,
    borrowerKey: bogeum.borrowerKey,
    terms: bogeum.terms,
    canGraduate: fund.canGraduate && bogeum.canGraduate,
    graduateNote: fund.graduateNote || bogeum.graduateNote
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
 * @param term 만기(년)
 * @return 가산금리(%p)
 */
function bankStressAdd(s, term) {
  const spec = POLICY.bank;
  const base = spec.stressBase[s.region];
  if (s.bankRateType === 'variable') return base;
  if (s.bankRateType === 'fixed') return 0;
  const share = spec.fixedYears / term;
  const idx = spec.stressShareBrackets.findIndex(upper => share < upper);
  const ratios = spec.stressRatio[s.region === 'other' ? 'other' : 'capital'][s.bankRateType];
  return Math.round(base * ratios[idx < 0 ? ratios.length - 1 : idx] * 1000) / 1000;
}

/**
 * 시중은행 주담대 심사 (DSR 40%, 스트레스 DSR 적용)
 * ponytail: 은행별 우대·신용점수, 총대출 1억 이하 DSR 면제 미반영 — 금리는 화면 입력값 사용
 * @param s 상태
 * @param ctx 심사 공통 값
 * @return 상품 결과
 */
function evaluateBank(s, ctx) {
  const spec = POLICY.bank;
  const label = '시중은행 주담대';
  const isCapital = s.region !== 'other';
  const terms = isCapital ? spec.terms.filter(t => t <= spec.capitalMaxTerm) : spec.terms;
  const term = resolveTerm(terms, s.term);
  const rate = s.bankRate;
  const stressAdd = bankStressAdd(s, term);
  const stressRate = rate + stressAdd;
  const dsrRoom = spec.dsrCap * ctx.income / 12 - s.debtMonthly;
  const limits = [
    { label: `LTV ${percent(ctx.ltvRate)}`, value: ctx.ltvAmount },
    {
      label: `DSR ${percent(spec.dsrCap)} (스트레스 금리 ${stressRate.toFixed(2)}%)`,
      value: Math.floor(maxPrincipalForMonthly(dsrRoom, stressRate, term * 12))
    },
    { label: isCapital ? '수도권·규제지역 주담대 상한' : '생애최초 LTV 80% 대출 상한', value: spec.loanCap }
  ];
  const { principal, binding } = applyLimits(limits);
  if (principal <= 0) return ineligibleLoan('bank', label, ['소득 대비 상환 여력(DSR)이 없음']);

  const notes = [
    `금리는 은행·신용점수에 따라 다름 — 입력한 금리로 계산. ${BANK_RATE_TYPE_LABELS[s.bankRateType]}은 한도 심사 때 ${stressAdd.toFixed(2)}%p를 더한 금리로 DSR을 계산(스트레스 DSR)`
  ];
  if (isCapital) notes.push(CAPITAL_MOVE_IN_NOTE);
  if (isCapital && s.term > spec.capitalMaxTerm) notes.push(`수도권·규제지역 주담대 만기는 최장 ${spec.capitalMaxTerm}년`);

  return eligibleLoan('bank', label, {
    notes,
    parts: [{ key: 'bank', label, principal, term, rate, baseRate: rate, items: [], rateAfter: null, changeYear: 0 }],
    limits, binding, dtiIncome: ctx.income, borrowerKey: null,
    terms,
    canGraduate: false,
    graduateNote: '시중은행 체증식은 계산하지 않음'
  });
}

const LOAN_ORDER = ['newborn', 'didimdol', 'mix', 'bogeum', 'bank'];
// 대안 상품을 보여줄 최소 한도 차이 (만 원)
const ALTERNATIVE_MIN_GAIN = 500;

/**
 * 추천 상품 선택 — 대출 가능한 상품 중 금리가 가장 낮은 것, 한도가 더 큰 상품은 대안으로
 * @param products 상품 결과 묶음
 * @return { recommended, alternative } — 상품 키 또는 null
 */
function recommendLoan(products) {
  const candidates = LOAN_ORDER.map(k => products[k]).filter(p => p.eligible && p.principal > 0);
  if (candidates.length === 0) return { recommended: null, alternative: null };
  const best = [...candidates].sort((a, b) => a.rate - b.rate || b.principal - a.principal)[0];
  const biggest = [...candidates].sort((a, b) => b.principal - a.principal || a.rate - b.rate)[0];
  const hasAlternative = biggest.principal - best.principal >= ALTERNATIVE_MIN_GAIN;
  return { recommended: best.type, alternative: hasAlternative ? biggest.type : null };
}

/**
 * 상품별 대출 심사와 추천
 * @param s 상태
 * @return { ctx, products, recommended, alternative }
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
  const mix = evaluateMix(st, ctx, fund, mixBogeum);
  const bank = evaluateBank(st, ctx);
  const products = { newborn, didimdol, mix, bogeum, bank };
  return { ctx, products, ...recommendLoan(products) };
}

/**
 * 신용대출 가능액 계산 — DSR 40% 안에서 주담대·다른 대출을 뺀 여력, 연소득 이내
 * @param s 상태
 * @param ctx 심사 공통 값
 * @param mortgageMonthly 주담대 월 상환액 (원리금균등 기준)
 * @return { max, used, binding }
 */
function evaluateCredit(s, ctx, mortgageMonthly) {
  const room = POLICY.bank.dsrCap * ctx.income / 12 - s.debtMonthly - mortgageMonthly;
  const { principal, binding } = applyLimits([
    { label: `DSR ${percent(POLICY.bank.dsrCap)}`, value: maxPrincipalForMonthly(room, s.creditRate, POLICY.credit.months) },
    { label: '연소득 이내', value: ctx.income * POLICY.credit.incomeMultiple }
  ]);
  return { max: principal, used: Math.min(s.credit, principal), binding };
}

/**
 * 상태로부터 전체 지표 계산
 * @param s 상태
 * @return 지표 묶음
 */
function computeMetrics(s) {
  const applianceTotal = s.appliances.reduce((sum, a) => sum + (a.checked ? a.price : 0), 0);
  const closingDetail = calculateClosingCosts(s.price, s.firstTimeTax, s.brokerVat);
  const closingTotal = closingDetail.totalClosing;
  const extraCostTotal = closingTotal + applianceTotal + s.interior;
  const totalCost = s.price + extraCostTotal;

  const loans = evaluateLoans(s);
  const selected = loans.products[s.loanType] || loans.products.didimdol;
  const parts = selected.eligible ? selected.parts : [];
  const isGraduated = s.repayType === 'graduated' && selected.canGraduate;
  const toSchedules = (graduated) => parts.map(p => buildLoanSchedule({
    principal: p.principal, years: p.term, rate: p.rate,
    rateAfter: p.rateAfter, changeYear: p.changeYear, graduated
  }));
  const schedules = toSchedules(isGraduated);
  const equalSchedules = isGraduated ? toSchedules(false) : schedules;
  const monthlyAt = (list, year) => list.reduce((sum, sc) => sum + (sc.monthlyByYear[year] || 0), 0);

  const mortgageTotal = parts.reduce((sum, p) => sum + p.principal, 0);
  const maxTerm = parts.reduce((max, p) => Math.max(max, p.term), 0);
  const mortgageYear1Monthly = monthlyAt(schedules, 1);
  const mortgageYear5Monthly = monthlyAt(schedules, 5);
  const mortgageYear6Monthly = monthlyAt(schedules, 6);
  const equalMortgageYear1 = monthlyAt(equalSchedules, 1);

  const credit = evaluateCredit(s, loans.ctx, equalMortgageYear1);
  const creditMonthly = calcMonthlyPayment(credit.used, s.creditRate, POLICY.credit.months);
  const creditTotalInterest = Math.max(0, creditMonthly * POLICY.credit.months - credit.used);
  const netCashNeeded = totalCost - mortgageTotal - credit.used;
  const totalInterest = schedules.reduce((sum, sc) => sum + sc.totalInterest, 0) + creditTotalInterest;

  // 심사 지표 — DTI: (주담대 + 다른 대출) ÷ 심사 소득, DSR: 신용대출까지 포함 ÷ 부부합산 소득
  // ponytail: DTI 는 다른 대출의 이자만 보지만 입력이 원리금이라 원리금 전체로 보수적으로 계산
  const dtiIncome = selected.dtiIncome || loans.ctx.income;
  const dti = dtiIncome > 0 ? (equalMortgageYear1 + s.debtMonthly) * 12 / dtiIncome : null;
  const dsr = loans.ctx.income > 0
    ? (equalMortgageYear1 + s.debtMonthly + creditMonthly) * 12 / loans.ctx.income
    : null;

  const net1 = estimateNetMonthly(s.salary1);
  const net2 = estimateNetMonthly(s.salary2);

  return {
    applianceTotal, closingDetail, closingTotal, extraCostTotal, totalCost,
    loans, selected, parts, schedules, maxTerm,
    mortgageTotal, netCashNeeded,
    isGraduated, equalFirst5Monthly: equalMortgageYear1 + creditMonthly,
    mortgageYear1Monthly, mortgageYear5Monthly, mortgageYear6Monthly,
    credit, creditMonthly,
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
  price: ['p', 10000, 90000],
  interior: ['i', 0, 5000],
  credit: ['c', 0, 5000],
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
  region: ['rg', { seoul: 's', regulated: 'r', capital: 'c', other: 'o' }],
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
const LEGACY_ONLY_KEYS = ['dr', 'br', 'cp'];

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

