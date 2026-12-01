// 계산 로직 (DOM 의존 없음 — 브라우저 전역 + node 테스트 겸용)
// 금액 단위는 전부 만 원

// 정책 기준값 — 정책이 바뀌면 여기만 수정
// 출처: 주택도시기금(디딤돌), 한국주택금융공사(보금자리론), 지방세특례제한법 제36조의3 (2026.12 웹 자료 교차 확인, 공식 공고 원문 대조는 못 함)
const POLICY = {
  asOf: '2026.12',
  maxHousePrice: 60000,                 // 디딤돌·보금자리론 대상 주택가격 상한 (6억)
  ltv: { capital: 0.7, other: 0.8 },    // 생애최초: 수도권·규제지역 70%, 그 외 80%
  didim: {
    limit: { firstTime: 24000, newlywed: 32000 },
    incomeCap: { firstTime: 7000, newlywed: 8500 }
  },
  bogeum: {
    limit: 42000,                       // 생애최초 4.2억
    incomeCap: { firstTime: 7000, newlywed: 8500 },
    newlywedSingleIncomeCap: 7000       // 신혼: 합산 초과여도 부부 중 1명 7,000 이하면 그 배우자 명의로 가능 (2026.10.19~)
  },
  acqTaxRelief: { max: 200, priceCap: 120000 }, // 생애최초 취득세 감면 (2028.12.31까지 연장)
  creditMonths: 60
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

/**
 * 보금자리론 체증식 상환 스케줄 생성
 * ponytail: 원금 상환액이 매년 일정 비율(30년 6%, 40년 4.2%)로 늘어나는 근사 모델. HF 실제 스케줄과 다를 수 있음
 */
function buildGraduatedSchedule(principal, annualRate, years) {
  const totalMonths = years * 12;
  if (principal <= 0 || totalMonths <= 0) {
    return {
      monthlyByYear: Array(years + 1).fill(0),
      remainingByYear: Array(years + 1).fill(0),
      totalInterest: 0
    };
  }

  const r = annualRate / 100 / 12;
  const annualGrowth = years === 40 ? 0.042 : 0.060;
  const monthlyGrowth = Math.pow(1 + annualGrowth, 1 / 12) - 1;
  const p1 = principal * monthlyGrowth / (Math.pow(1 + monthlyGrowth, totalMonths) - 1);

  let balance = principal;
  let totalInterest = 0;
  const monthlyByYear = [0];
  const remainingByYear = [principal];

  for (let y = 1; y <= years; y++) {
    let yearPaymentSum = 0;
    for (let m = 1; m <= 12; m++) {
      const monthIdx = (y - 1) * 12 + m;
      const interest = balance * r;
      let principalPaid = p1 * Math.pow(1 + monthlyGrowth, monthIdx - 1);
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
 * 정책대출 상품별 자격 확인 (주택가격·소득)
 * ponytail: 순자산·주택 수·DTI 심사는 미반영. 화면 안내 문구로만 고지
 * ponytail: 디딤돌 신혼 1인 소득 기준은 시행 여부 미확인이라 합산만 적용. 공고 확인되면 보금자리와 같은 방식으로 추가
 * @param s 상태
 * @return { didimOk, bogeumOk, bogeumSingleIncome, reasons }
 *   bogeumSingleIncome: 1인 소득 기준으로 보금자리 자격을 얻었을 때 명의자 키('salary1'|'salary2'), 아니면 null
 */
function checkEligibility(s) {
  const key = s.newlywed ? 'newlywed' : 'firstTime';
  const income = s.salary1 + s.salary2;
  const reasons = [];
  let didimOk = true;
  let bogeumOk = true;

  if (s.price > POLICY.maxHousePrice) {
    didimOk = bogeumOk = false;
    reasons.push(`주택가격 ${formatManwon(POLICY.maxHousePrice, false)} 초과 — 디딤돌·보금자리론 대상 아님`);
  }
  if (income > POLICY.didim.incomeCap[key]) {
    didimOk = false;
    reasons.push(`부부합산 연소득 ${POLICY.didim.incomeCap[key].toLocaleString()}만 초과 — 디딤돌 대상 아님`);
  }
  let bogeumSingleIncome = null;
  if (income > POLICY.bogeum.incomeCap[key]) {
    // 소득 0인 배우자는 명의자가 되어도 대출이 나오지 않으므로 제외. 둘 다 해당하면 DTI 여유가 큰 고소득 쪽
    const singleCap = POLICY.bogeum.newlywedSingleIncomeCap;
    const candidates = ['salary1', 'salary2']
      .filter(k => s[k] > 0 && s[k] <= singleCap)
      .sort((a, b) => s[b] - s[a]);
    bogeumSingleIncome = s.newlywed && candidates.length > 0 ? candidates[0] : null;
    if (!bogeumSingleIncome) {
      bogeumOk = false;
      reasons.push(s.newlywed
        ? `부부합산 ${POLICY.bogeum.incomeCap[key].toLocaleString()}만 초과, 1인 ${singleCap.toLocaleString()}만 이하인 배우자도 없음 — 보금자리론 대상 아님`
        : `부부합산 연소득 ${POLICY.bogeum.incomeCap[key].toLocaleString()}만 초과 — 보금자리론 대상 아님`);
    }
  }
  return { didimOk, bogeumOk, bogeumSingleIncome, reasons };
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

  const eligibility = checkEligibility(s);
  const ltvRate = s.capital ? POLICY.ltv.capital : POLICY.ltv.other;
  const ltvMax = Math.floor(s.price * ltvRate);
  const didimLimit = POLICY.didim.limit[s.newlywed ? 'newlywed' : 'firstTime'];
  const useDidim = (s.loanType === 'mix' || s.loanType === 'didimdol') && eligibility.didimOk;
  const useBogeum = (s.loanType === 'mix' || s.loanType === 'bogeum') && eligibility.bogeumOk;

  const didimPrincipal = useDidim ? Math.min(didimLimit, ltvMax) : 0;
  const bogeumPrincipal = useBogeum ? Math.min(POLICY.bogeum.limit, Math.max(0, ltvMax - didimPrincipal)) : 0;
  const mortgageTotal = didimPrincipal + bogeumPrincipal;
  const netCashNeeded = totalCost - mortgageTotal - s.credit;

  const mMonths = s.term * 12;
  const didimMonthly = calcMonthlyPayment(didimPrincipal, s.didimRate, mMonths);
  const bogeumEqualMonthly = calcMonthlyPayment(bogeumPrincipal, s.bogeumRate, mMonths);
  const equalMortgageMonthly = didimMonthly + bogeumEqualMonthly;

  const creditMonthly = calcMonthlyPayment(s.credit, s.creditRate, POLICY.creditMonths);
  const creditTotalInterest = Math.max(0, creditMonthly * POLICY.creditMonths - s.credit);
  const equalFirst5Monthly = equalMortgageMonthly + creditMonthly;

  const isGraduated = s.loanType === 'bogeum' && s.repayType === 'graduated';
  let gradSchedule = null;
  let mortgageYear1Monthly = equalMortgageMonthly;
  let mortgageYear5Monthly = equalMortgageMonthly;
  let mortgageYear6Monthly = equalMortgageMonthly;
  let totalInterest;

  if (isGraduated) {
    gradSchedule = buildGraduatedSchedule(bogeumPrincipal, s.bogeumRate, s.term);
    mortgageYear1Monthly = gradSchedule.monthlyByYear[1];
    mortgageYear5Monthly = gradSchedule.monthlyByYear[Math.min(5, s.term)];
    mortgageYear6Monthly = gradSchedule.monthlyByYear[Math.min(6, s.term)];
    totalInterest = gradSchedule.totalInterest + creditTotalInterest;
  } else {
    totalInterest = Math.max(0, equalMortgageMonthly * mMonths - mortgageTotal) + creditTotalInterest;
  }

  const monthlyFirstYearTotal = mortgageYear1Monthly + creditMonthly;
  const net1 = estimateNetMonthly(s.salary1);
  const net2 = estimateNetMonthly(s.salary2);

  return {
    applianceTotal, closingDetail, closingTotal, extraCostTotal, totalCost,
    eligibility, ltvRate, ltvMax, didimLimit,
    didimPrincipal, bogeumPrincipal, mortgageTotal, netCashNeeded,
    isGraduated, gradSchedule, equalFirst5Monthly,
    mortgageYear1Monthly, mortgageYear5Monthly, mortgageYear6Monthly, creditMonthly,
    monthlyFirstYearTotal,
    monthlyYear5Total: mortgageYear5Monthly + creditMonthly,
    monthlyAfter5: mortgageYear6Monthly,
    initialMonthlySaving: Math.max(0, equalFirst5Monthly - monthlyFirstYearTotal),
    totalInterest,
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
const SHARE_NUM_KEYS = {
  price: ['p', 10000, 90000],
  interior: ['i', 0, 5000],
  didimRate: ['dr', 2.8, 4.5],
  bogeumRate: ['br', 3.8, 5.8],
  credit: ['c', 0, 5000],
  creditRate: ['cr', 3.5, 6.5],
  salary1: ['s1', 0, 30000],
  salary2: ['s2', 0, 30000]
};
const SHARE_BOOL_KEYS = { firstTimeTax: 'ft', brokerVat: 'bv', newlywed: 'nw', capital: 'cp' };
const LOAN_CODES = { mix: 'm', bogeum: 'b', didimdol: 'd' };
const TERMS = [30, 40];
const APPLIANCE_PRICE_MAX = 1000;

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
  if (s.term !== defaults.term) p.set('y', String(s.term));
  if (s.loanType !== defaults.loanType) p.set('t', LOAN_CODES[s.loanType]);
  if (s.loanType === 'bogeum' && s.repayType === 'graduated') p.set('r', 'g');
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
  const next = { ...defaults };

  Object.entries(SHARE_NUM_KEYS).forEach(([key, [short, min, max]]) => {
    const raw = p.get(short);
    const val = Number(raw);
    if (raw === null || raw.trim() === '' || !Number.isFinite(val)) return;
    next[key] = Math.min(max, Math.max(min, val));
  });
  const term = Number(p.get('y'));
  if (TERMS.includes(term)) next.term = term;
  const loanType = Object.keys(LOAN_CODES).find(k => LOAN_CODES[k] === p.get('t'));
  if (loanType) next.loanType = loanType;
  if (p.get('r') === 'g') next.repayType = 'graduated';
  Object.entries(SHARE_BOOL_KEYS).forEach(([key, short]) => {
    if (p.has(short)) next[key] = p.get(short) === '1';
  });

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
    calcMonthlyPayment, calcRemainingPrincipal, buildGraduatedSchedule,
    checkEligibility, computeMetrics,
    CUSTOM_APPLIANCE_LIMIT, sanitizeApplianceName, encodeShareQuery, decodeShareQuery
  };
}

