// 계산 로직 회귀 확인 (node test.js)
const assert = require('node:assert/strict');
const c = require('./calc.js');

const near = (v, target, tol, msg) => assert.ok(Math.abs(v - target) <= tol, `${msg || ''} ${v} vs ${target}`);
// 원리금균등 역산 — 엔진과 별개로 직접 계산한 기대값
const pv = (monthly, rate, months) => {
  const r = rate / 100 / 12;
  return monthly * (1 - Math.pow(1 + r, -months)) / r;
};
const r2 = (v) => Math.round(v * 100) / 100;
const pmt = (principal, rate, months) => {
  const r = rate / 100 / 12;
  return principal * r / (1 - Math.pow(1 + r, -months));
};

// 신혼 맞벌이 8,000만, 서울(규제지역) 5억, 만 33세, 무자녀
const base = {
  price: 50000, firstTimeTax: true, brokerVat: true, interior: 0,
  loanType: 'didimdol', repayType: 'equal', term: 30,
  fundRateType: 'variable', subscription: 0, bankRate: 4.2, bankRateType: 'variable',
  cash: 10000, creditRate: 5.0,
  salary1: 4500, salary2: 3500, age: 33, children: 0, netAsset: 20000, debtMonthly: 0,
  newlywed: true, newborn: false, region: 'seoul',
  appliances: [{ checked: true, price: 1180 }]
};
const loans = (patch) => c.evaluateLoans({ ...base, ...patch });
const run = (patch) => c.computeMetrics({ ...base, ...patch });

// ── 디딤돌 신혼부부전용 ──
let L = loans({});
let p = L.products.didimdol;
assert.equal(p.label, '디딤돌 신혼부부전용');
assert.equal(p.rate, 3.85);                                   // 7천~8.5천 구간 30년
assert.equal(p.principal, 35000 - 5500);                      // LTV 70% − 서울 방공제, 상품 한도 3.2억보다 작음
assert.equal(p.binding, '집값의 70%(LTV) − 방공제');              // 용어 대신 뜻을 앞에
assert.equal(loans({ region: 'other' }).products.didimdol.principal, 32000);     // 지방은 LTV 80%·방공제 없음 → 상품 한도
assert.equal(loans({ region: 'other' }).products.didimdol.rate, 3.65);           // 수도권 밖 −0.2%p
assert.equal(loans({ region: 'capital' }).products.didimdol.principal, 35000 - 4800);
assert.equal(loans({ salary1: 2000, salary2: 1500, price: 30000 }).products.didimdol.principal, 21000); // 연소득 4천 이하 + 3억 이하는 방공제 제외

// 금리유형 가산: 순수 고정 +0.3, 10년 고정 후 변동을 만기 10년으로 고르면 +0.3
assert.equal(loans({ fundRateType: 'fixed' }).products.didimdol.rate, 4.15);
assert.equal(loans({ fundRateType: 'fiveYear' }).products.didimdol.rate, 3.95);
assert.equal(loans({ fundRateType: 'tenYear', term: 10 }).products.didimdol.rate, 3.90);

// 외벌이도 가능 — 합산 소득이 곧 한 사람 소득
p = loans({ salary1: 5000, salary2: 0 }).products.didimdol;
assert.ok(p.eligible);
assert.equal(p.rate, 3.50);

// 신혼 1인 소득 기준: 합산 8.5천 초과, 1인 6천 이하 → 그 사람 명의, 최고금리 + 0.3, DTI 는 그 사람 소득
p = loans({ salary1: 6500, salary2: 3000 }).products.didimdol;
assert.equal(p.borrowerKey, 'salary2');
assert.equal(p.rate, 4.15);
assert.equal(p.dtiIncome, 3000);
assert.ok(!loans({ salary1: 6500, salary2: 6500 }).products.didimdol.eligible);  // 둘 다 6천 초과
assert.ok(!loans({ salary1: 9000, salary2: 0 }).products.didimdol.eligible);     // 소득 0 배우자는 명의자 불가
assert.equal(loans({}).products.didimdol.borrowerKey, null);                     // 합산 기준 통과면 1인 기준 미적용

// 순자산 5.11억 초과는 기금 대출 불가, 보금자리론은 자산 기준 없음
L = loans({ netAsset: 52000 });
assert.ok(!L.products.didimdol.eligible);
assert.ok(L.products.didimdol.reasons[0].includes('순자산'));
assert.ok(L.products.bogeum.eligible);

// ── 디딤돌 생애최초 (비신혼) ──
p = loans({ newlywed: false, salary1: 4000, salary2: 2000, region: 'other' }).products.didimdol;
assert.equal(p.label, '디딤돌 생애최초');
assert.equal(p.rate, r2(3.80 - 0.2 - 0.2));                       // 4천~7천 30년 − 지방 − 생애최초 우대
assert.equal(p.principal, 24000);                             // 생애최초 한도 2.4억
assert.ok(!loans({ newlywed: false }).products.didimdol.eligible);               // 합산 8천 > 7천, 비신혼은 1인 기준 없음
assert.ok(!loans({ newlywed: false, salary1: 4000, salary2: 2000, price: 55000 }).products.didimdol.eligible); // 무자녀 5억 초과
// 3자녀 + 청약 15년: 우대 0.7 + 0.5 → 상한 0.7
p = loans({ newlywed: false, salary1: 5000, salary2: 0, children: 3, subscription: 15 }).products.didimdol;
assert.equal(p.rate, r2(3.80 - 0.7));
assert.equal(p.principal, 35000 - 5500);                      // 2자녀 이상 한도 3.2억보다 LTV − 방공제가 작음

// DTI 가 한도를 정하는 경우: 외벌이 1,500만, 지방 3억
p = loans({ newlywed: false, salary1: 1500, salary2: 0, price: 30000, region: 'other' }).products.didimdol;
assert.ok(p.binding.includes('DTI'));
near(p.principal, pv(0.6 * 1500 / 12, p.rate, 360), 1, 'DTI 역산');

// ── 신생아 특례 ──
L = loans({ newborn: true, children: 1 });
p = L.products.newborn;
assert.equal(p.rate, 2.90);                                   // 6천~8.5천 구간 30년
assert.equal(p.parts[0].rateAfter, 3.65);                     // 5년 후 +0.75%p
assert.equal(p.principal, 35000);                             // 방공제 없음, LTV 70%
assert.equal(run({ newborn: true, children: 1, cash: 20000 }).advice.recommended, 'newborn');
assert.ok(!L.products.mix.eligible);                          // 신생아만으로 LTV 를 다 써서 보금자리 여력 없음
assert.ok(!loans({ newborn: true, salary1: 14000, salary2: 0 }).products.newborn.eligible);   // 외벌이 1.3억 초과
assert.ok(loans({ newborn: true, salary1: 12000, salary2: 7000 }).products.newborn.eligible);  // 맞벌이 1.9억, 각자 1.3억 이하
assert.ok(!loans({}).products.newborn.eligible);
// 8,500만 초과: 특례 종료 후 접수 월 고시 금리(2026.12 접수분 4.86%) — 시중은행 입력 금리와 무관
p = loans({ newborn: true, children: 1, salary1: 6000, salary2: 4000, bankRate: 6.5 }).products.newborn;
assert.equal(p.parts[0].rateAfter, 4.86);
assert.ok(p.notes[0].includes('4.86%'));
assert.ok(loans({ newborn: true, children: 1, price: 62000 }).products.newborn.notes.some(n => n.includes('6억 초과')));
// 기존 자녀 2명(+신생아) 우대 0.2
assert.equal(loans({ newborn: true, children: 3 }).products.newborn.rate, 2.70);
// 특례기간 뒤 월 상환액 증가
let m = run({ newborn: true, children: 1, loanType: 'newborn' });
assert.ok(m.mortgageYear6Monthly > m.mortgageYear1Monthly);
near(m.mortgageYear1Monthly, pmt(35000, 2.90, 360), 0.01, '신생아 1년 차');

// ── 보금자리론 ──
p = loans({}).products.bogeum;
assert.equal(p.rate, 5.40);                                   // 30년 5.20 + 규제지역 0.2, 합산 7천 초과라 우대 없음
assert.equal(p.principal, 35000);
p = loans({ salary1: 5000, salary2: 0, region: 'capital' }).products.bogeum;
assert.equal(p.rate, r2(5.20 - 0.1 - 0.3));                       // 저소득청년 + 신혼 우대
assert.equal(loans({ newlywed: false, children: 1, salary1: 5000, salary2: 4000 }).products.bogeum.eligible, true); // 1자녀 9천
assert.equal(loans({ newlywed: false, salary1: 5000, salary2: 2500 }).products.bogeum.eligible, false);              // 무자녀 비신혼 7천
// 신혼 1인 특례: 합산 > 8.5천, 1인 7천 이하 → 그 사람 차주, DTI 는 그 사람 소득
p = loans({ salary1: 6500, salary2: 3000 }).products.bogeum;
assert.equal(p.borrowerKey, 'salary1');
assert.equal(p.dtiIncome, 6500);
assert.ok(!loans({ salary1: 8000, salary2: 7500 }).products.bogeum.eligible);
assert.ok(!loans({ salary1: 6000, salary2: 3000, newlywed: false }).products.bogeum.eligible);
// 만기 나이 제한: 40년 만 40세 미만(신혼 50), 50년 만 35세 미만(신혼 40)
assert.deepEqual(loans({ newlywed: false, salary1: 4000, salary2: 2000, age: 36 }).products.bogeum.terms, [10, 15, 20, 30, 40]);
assert.deepEqual(loans({ age: 36 }).products.bogeum.terms, [10, 15, 20, 30, 40, 50]);
assert.equal(loans({ newlywed: false, salary1: 4000, salary2: 2000, age: 45, term: 50 }).products.bogeum.parts[0].term, 30);
// 6억 초과는 정책대출 불가
L = loans({ price: 65000 });
assert.ok(!L.products.bogeum.eligible && !L.products.didimdol.eligible && !L.products.mix.eligible);
assert.equal(run({ price: 65000 }).advice.recommended, 'bank');

// ── 디딤돌 + 보금자리 혼합 ──
p = loans({}).products.mix;
assert.equal(p.parts[0].principal, 29500);
assert.equal(p.parts[1].principal, 5500);                     // 남은 LTV 를 보금자리로
near(p.rate, (29500 * 3.85 + 5500 * 5.40) / 35000, 1e-9, '가중 금리');
assert.equal(p.parts[1].rate, 5.40);

// 혼합은 두 대출 같은 명의 — 디딤돌 명의자(배우자 3,000만) 소득으로 보금자리 DTI 를 다시 심사
p = loans({ salary1: 6500, salary2: 3000 }).products.mix;
assert.equal(p.borrowerKey, 'salary2');
assert.equal(p.parts[0].principal, 29500);
near(p.parts[1].principal, pv(0.6 * 3000 / 12 - pmt(29500, 4.15, 360), 5.40, 360), 1, '혼합 보금자리 DTI (배우자 명의)');
assert.ok(loans({ salary1: 6500, salary2: 3000 }).products.didimdol.notes.some(n => n.includes('본인 나이')));

// 2년 내 출산이면 자녀 수 입력이 0이어도 1명으로 심사
L = loans({ newborn: true, children: 0, newlywed: false, salary1: 5000, salary2: 3500 });
assert.ok(L.products.bogeum.eligible);                        // 1자녀 소득 상한 9,000만
assert.equal(loans({ newborn: true, children: 0, salary1: 5000, salary2: 3900 }).products.didimdol.rate, 3.85); // 자녀 우대 0.3%p

// 경기 규제지역: 방공제 4,800만(과밀억제권역), 보금자리 규제지역 가산은 서울과 같음
L = loans({ region: 'regulated' });
assert.equal(L.products.didimdol.principal, 35000 - 4800);
assert.equal(L.products.bogeum.rate, 5.40);
assert.equal(loans({ region: 'capital' }).products.bogeum.rate, 5.20);

// ── 방공제: 최우선변제 소액보증금 (아파트 방 1개분, 집값의 1/2 까지) ──
// 구간: 서울 5,500 / 과밀억제권역·세종·용인·화성·김포 4,800 / 광역시·안산·광주·파주·이천·평택 2,800 / 그 밖 2,500
assert.equal(loans({ region: 'capitalMid', price: 40000 }).products.didimdol.principal, 28000 - 2800);   // 5억이면 상품 한도 3.2억이 먼저 걸림
assert.equal(loans({ region: 'capitalOuter', price: 40000 }).products.didimdol.principal, 28000 - 2500);
assert.equal(loans({ region: 'metro' }).products.didimdol.principal, 32000);       // 수도권 밖 디딤돌은 MCG 가입으로 면제 → 상품 한도
assert.equal(loans({ region: 'metro' }).products.didimdol.rate, 3.65);             // 수도권 밖 −0.2%p
assert.ok(loans({ region: 'metro' }).products.didimdol.notes.some(n => n.includes('MCG')));
assert.equal(loans({ price: 10000 }).products.didimdol.principal, 7000 - 5000);     // 집값의 1/2(5,000만)까지만
// 시중은행도 방공제 — MCI 를 받아 주는 은행이 드묾. 6억 상한에서도 뺌 (보수적)
assert.equal(loans({}).products.bank.principal, 35000 - 5500);
assert.equal(loans({ region: 'sejong' }).products.bank.principal, 40000 - 4800);
assert.equal(loans({ region: 'metro' }).products.bank.principal, 40000 - 2800);
assert.ok(loans({}).products.bank.notes.some(n => n.includes('MCI')));
assert.ok(loans({}).products.bank.notes.some(n => n.includes('KB국민은행')));
assert.ok(loans({ region: 'metro' }).products.bank.notes.some(n => n.includes('2026.12.31')));   // 지방 스트레스 0.75%p 기한
assert.ok(!loans({}).products.bank.notes.some(n => n.includes('2026.12.31')));
// 신생아 특례: 6억 이하는 방공제 제외, 6억 초과는 방공제
assert.equal(loans({ newborn: true, children: 1, price: 60000 }).products.newborn.principal, 40000);
assert.equal(loans({ newborn: true, children: 1, price: 62000 }).products.newborn.principal, 43400 - 5500);
// 보금자리론은 아파트 방공제 없음
assert.equal(loans({ region: 'capitalMid' }).products.bogeum.principal, 35000);

// ── 전입 의무 안내: 기금 대출 1개월, 수도권·규제지역 주담대 6개월 (혼합은 기금 쪽만) ──
L = loans({});
assert.ok(L.products.didimdol.notes.some(n => n.includes('1개월')));
assert.ok(L.products.bogeum.notes.some(n => n.includes('6개월')));
assert.ok(L.products.bank.notes.some(n => n.includes('6개월')));
assert.ok(!L.products.mix.notes.some(n => n.includes('6개월')));
assert.ok(!loans({ region: 'other' }).products.bogeum.notes.some(n => n.includes('6개월')));

// ── 시중은행: DSR 40% + 스트레스 DSR (지역 기본값 × 금리유형·고정기간 비중별 비율) ──
const bankAt = (patch) => loans({ salary1: 3000, salary2: 0, price: 80000, ...patch }).products.bank;
const bankRoom = 0.4 * 3000 / 12;                             // 월 DSR 여력 100만
p = bankAt({});
assert.ok(p.binding.includes('DSR'));
near(p.principal, pv(bankRoom, 4.2 + 3.0, 360), 1, '수도권 변동형 +3.0%p');
near(bankAt({ bankRateType: 'periodic' }).principal, pv(bankRoom, 4.2 + 1.2, 360), 1, '수도권 주기형 30년(5/30) 40%');
near(bankAt({ bankRateType: 'mixed', term: 15 }).principal, pv(bankRoom, 4.2 + 1.8, 180), 1, '수도권 혼합형 15년(5/15) 60%');
near(bankAt({ bankRateType: 'periodic', term: 10 }).principal, pv(bankRoom, 4.2 + 0.6, 120), 1, '주기형 10년(5/10=50%) 20%');
near(bankAt({ bankRateType: 'fixed' }).principal, pv(bankRoom, 4.2, 360), 1, '순수 고정형 0');
p = bankAt({ bankRateType: 'periodic', region: 'other', term: 40 });
assert.equal(p.parts[0].term, 40);
near(p.principal, pv(bankRoom, 4.2 + 0.75 * 0.3, 480), 1, '수도권 밖 주기형 40년 30%');
assert.equal(loans({ term: 40 }).products.bank.parts[0].term, 30);              // 수도권·규제지역 최장 30년
assert.deepEqual(loans({}).products.bank.terms, [10, 15, 20, 30]);
assert.equal(loans({ salary1: 20000, salary2: 10000, price: 90000 }).products.bank.principal, 60000 - 5500); // 수도권 6억 상한 − 방공제
assert.equal(loans({ salary1: 20000, salary2: 10000, price: 90000, region: 'other' }).products.bank.principal, 60000 - 2500); // 생애최초 6억 − 방공제
assert.equal(run({ salary1: 0, salary2: 0 }).advice.recommended, null);

// ── 신용대출: 부부 각자 연소득 이내 + 각자 DSR 40% (주담대·다른 대출은 주담대 명의자 몫) ──
m = run({});                                                  // 현금 1억, 디딤돌 2.95억은 본인 명의
assert.equal(m.totalCost, 52005);                             // 5억 + 부대 825만 + 가전 1,180만
// 신용대출 DSR 은 원금 ÷ 5년 + 이자 (원리금균등보다 부담을 크게 봄)
const creditMax = (room, rate) => Math.floor(room / (1 / 60 + rate / 1200));
const ownRoom = creditMax(0.4 * 4500 / 12 - pmt(29500, 3.85, 360), 5.0);
const self = m.credit.people.find(x => x.key === 'salary1');
const spouse = m.credit.people.find(x => x.key === 'salary2');
assert.equal(self.max, ownRoom);
assert.ok(self.binding.includes('DSR'));
assert.equal(spouse.max, 3500);                               // 배우자는 주담대가 없어 연소득만큼
assert.equal(spouse.binding, '연소득 이내');
assert.equal(m.credit.max, ownRoom + 3500);
m = run({ debtMonthly: 150 });
assert.equal(m.credit.people.find(x => x.key === 'salary1').max, 0);   // 다른 대출도 명의자 몫이라 본인 여력 없음
assert.equal(m.credit.max, 3500);
// 1인 소득 특례로 배우자 명의면 주담대 부담도 배우자 쪽
m = run({ salary1: 6500, salary2: 3000 });
assert.equal(m.credit.people.find(x => x.key === 'salary2').max, 0);
assert.equal(m.credit.max, 6500);
// 본인 소득이 없으면 배우자가 명의자
m = run({ salary1: 0, salary2: 5000 });
assert.deepEqual(m.credit.people.map(x => x.key), ['salary2']);
assert.equal(m.credit.max, creditMax(0.4 * 5000 / 12 - pmt(29500, 3.50, 360), 5.0));
// 혼합에서 디딤돌만 1인 소득 명의(배우자)면 보금자리도 같은 명의 — 신용대출 심사의 주담대 부채도 배우자 몫
m = run({ children: 1, salary1: 3000, salary2: 6000, cash: 12005, loanType: 'mix' });
assert.equal(m.loans.products.mix.borrowerKey, 'salary2');
assert.equal(m.credit.people.find(x => x.key === 'salary1').max, 3000);
assert.equal(m.credit.people.find(x => x.key === 'salary2').max,
  creditMax(0.4 * 6000 / 12 - pmt(29500, 3.85, 360) - pmt(5500, 5.40, 360), 5.0));   // 1인 기준 +0.3 − 자녀 우대 0.3
// 1인 1억 상한 — 연소득·DSR 여력이 커도 1억까지 (규제지역 1억 초과 시 1년간 주택 구입 금지, 대형 은행 자체 상한)
m = run({ salary1: 15000, salary2: 12000, price: 90000, loanType: 'bank' });
assert.ok(m.credit.people.every(x => x.max <= 10000));
assert.equal(m.credit.people.find(x => x.key === 'salary2').max, 10000);
assert.equal(m.credit.people.find(x => x.key === 'salary2').binding, '1인 1억 상한');

// ── 자금 계획: 현금 → 주담대(한도 안) → 신용대출 → 부족분 ──
m = run({});
assert.equal(m.mortgageTotal, 29500);
assert.equal(m.credit.used, m.credit.max);                    // 모자라서 신용대출을 끝까지 씀
assert.equal(m.shortfall, 52005 - 10000 - 29500 - m.credit.max);
assert.equal(m.cashNeeded, 52005 - 29500 - m.credit.max);     // 대출을 최대로 받을 때 필요한 현금
assert.ok(!m.plan.isFeasible);
m = run({ cash: 30000 });                                     // 모자란 만큼만 빌림 — 신용대출 없음
assert.equal(m.mortgageTotal, 22005);
assert.equal(m.credit.used, 0);
assert.equal(m.shortfall, 0);
near(m.mortgageYear1Monthly, pmt(22005, 3.85, 360), 1e-6, '줄인 원금 상환액');
m = run({ cash: 60000 });                                     // 현금으로 전부
assert.equal(m.mortgageTotal, 0);
assert.equal(m.credit.used, 0);
assert.equal(m.monthlyFirstYearTotal, 0);
assert.ok(m.advice.isFeasible);
// 혼합은 금리 높은 보금자리부터 줄임
assert.deepEqual(run({ loanType: 'mix', cash: 20000 }).parts.map(x => x.principal), [29500, 2505]);
assert.deepEqual(run({ loanType: 'mix', cash: 25000 }).parts.map(x => x.principal), [27005]);

// ── 추천: 보유 현금으로 살 수 있는 조합 중 첫해 이자가 가장 적은 것 ──
m = run({ cash: 20000 });                                     // 빌릴 돈 3억 2,005만
assert.ok(m.advice.isFeasible);
assert.equal(m.advice.recommended, 'didimdol');               // 디딤돌 + 신용 2,505만(5.0%)이 보금자리 섞기(5.4%)보다 쌈
assert.equal(m.advice.alternative, 'mix');                    // 신용대출 없이 되는 것 중 최선
assert.equal(m.advice.cheaper, null);
m = run({ cash: 15000 });                                     // 빌릴 돈 3억 7,005만 — 디딤돌만으로는 부족
assert.equal(m.advice.recommended, 'mix');
assert.equal(m.advice.cheaper, 'didimdol');                   // 금리는 더 낮지만 현금 부족
assert.equal(m.advice.alternative, null);                     // 신용대출 없이 되는 상품 없음
m = run({});                                                  // 현금 1억 — 어느 조합도 안 됨
assert.ok(!m.advice.isFeasible);
assert.equal(m.advice.recommended, 'mix');                    // 부족분이 가장 작은 것 (보금자리론과 같으면 이자 적은 쪽)
assert.ok(m.affordablePrice > 10000 && m.affordablePrice < 50000);
assert.ok(run({ price: m.affordablePrice }).advice.isFeasible);
assert.ok(!run({ price: m.affordablePrice + 100 }).advice.isFeasible);
assert.equal(run({ cash: 30000 }).affordablePrice > 50000, true);
// 신용대출은 여력이 큰 사람부터 씀
m = run({ cash: 20000 });
assert.deepEqual(m.credit.people.map(x => [x.key, x.used]), [['salary1', 0], ['salary2', 2505]]);
assert.ok(run({}).credit.people.every(x => x.used === x.max));                 // 모자라면 둘 다 끝까지
// 주담대는 전부 안 되지만 현금 + 신용대출로 되면 살 수 있는 것으로 봄 — 자금 패널·최고 매매가와 같은 판정
m = run({ salary1: 3000, salary2: 3000, debtMonthly: 300, cash: 50000 });
assert.deepEqual(Object.keys(m.plans), []);
assert.ok(m.plan.isFeasible && m.plan.credit.used > 0);
assert.ok(m.advice.isFeasible);
assert.equal(m.advice.recommended, null);
assert.equal(m.advice.creditOnly.credit.used, m.plan.credit.used);
assert.ok(m.affordablePrice >= 50000);

// ── 체증식 ──
m = run({ loanType: 'bogeum', repayType: 'graduated' });
assert.ok(m.isGraduated);
assert.ok(m.monthlyFirstYearTotal < m.equalFirst5Monthly);
assert.ok(!run({ loanType: 'bogeum', repayType: 'graduated', age: 40 }).isGraduated);   // 만 40세 이상
assert.ok(!run({ repayType: 'graduated' }).isGraduated);                               // 기금은 순수 고정만
assert.ok(run({ repayType: 'graduated', fundRateType: 'fixed' }).isGraduated);
assert.ok(loans({ fundRateType: 'fixed' }).products.didimdol.graduateNote.includes('근로소득자'));
// 체증식은 DTI 를 첫 10년 평균 상환액으로 심사 → DTI 가 정하는 한도가 커짐 (HF 업무처리기준)
const lowIncome = { newlywed: false, salary1: 1500, salary2: 0, price: 30000, region: 'other', fundRateType: 'fixed' };
const equalDidim = loans(lowIncome).products.didimdol;
const gradDidim = loans({ ...lowIncome, repayType: 'graduated' }).products.didimdol;
assert.ok(equalDidim.binding.includes('DTI') && !equalDidim.binding.includes('체증식'));
assert.ok(gradDidim.binding.includes('체증식 첫 10년 평균'));
assert.ok(gradDidim.principal > equalDidim.principal);
m = run({ ...lowIncome, repayType: 'graduated', cash: 0 });  // 한도까지 빌리면 화면 DTI 도 60%
assert.ok(m.isGraduated);
near(m.dti, 0.6, 0.002, '체증식 DTI 표시');
assert.ok(loans({ ...lowIncome, repayType: 'graduated', term: 10 }).products.didimdol.binding.includes('체증식 첫 5년 평균'));
// 신생아 특례 체증식: 한도와 화면 DTI 모두 특례금리 기준 평균 — 6년 차 금리 인상을 표시에만 넣지 않음
m = run({ newborn: true, children: 1, loanType: 'newborn', repayType: 'graduated', salary1: 2500, salary2: 0, region: 'other', cash: 0 });
assert.ok(m.selected.binding.includes('체증식'));
near(m.dti, 0.6, 0.002, '신생아 체증식 DTI 표시');
// 혼합에서 보금자리만 체증식이 안 되면(50년) 그 사유를 보여 줌
p = loans({ term: 50, fundRateType: 'fixed', repayType: 'graduated' }).products.mix;
assert.equal(p.canGraduate, false);
assert.equal(p.graduateNote, '50년 만기는 체증식을 고를 수 없습니다.');
// 대출이 0원이면 체증식 적용으로 보지 않음
assert.ok(!run({ loanType: 'bogeum', repayType: 'graduated', cash: 60000 }).isGraduated);
// 체증식 정의: 매월 원리금 합계가 만기까지 증가 — 금리가 높아도(보금자리 40년 5.45%) 초기 부담이 균등보다 작아야 함
m = run({ loanType: 'bogeum', repayType: 'graduated', term: 40 });
assert.equal(m.parts[0].rate, 5.45);
assert.ok(m.monthlyFirstYearTotal < m.equalFirst5Monthly, '40년 체증식 초기 부담');
const gradYears = m.schedules[0].monthlyByYear;
assert.ok(gradYears.slice(2, 40).every((v, i) => v > gradYears[i + 1]), '연도별 상환액 증가');
// 신생아 특례 체증식 + 6년 차 금리 변경: 상환액 계속 증가, 만기 잔액 0
m = run({ loanType: 'newborn', newborn: true, children: 1, repayType: 'graduated' });
assert.ok(m.isGraduated);
const newbornYears = m.schedules[0].monthlyByYear;
assert.ok(newbornYears.slice(2, 30).every((v, i) => v > newbornYears[i + 1]), '금리 변경 체증식 증가');
near(m.schedules[0].remainingByYear[30], 0, 1e-6, '금리 변경 체증식 만기 잔액');

// 만기가 다른 혼합(기금 30년 + 보금자리 40년) 합산
m = run({ loanType: 'mix', term: 40 });
assert.deepEqual(m.parts.map(p => p.term), [30, 40]);
assert.equal(m.maxTerm, 40);
near(m.mortgageYear1Monthly, pmt(29500, 3.85, 360) + pmt(5500, 5.45, 480), 1e-6, '혼합 월 상환액 합산');
near(m.schedules[0].remainingByYear[30] + m.schedules[1].remainingByYear[40], 0, 1e-6, '혼합 만기 잔액');

// 대상이 아닌 상품을 고르면 주담대 0
m = run({ loanType: 'newborn' });
assert.equal(m.mortgageTotal, 0);
assert.equal(m.mortgageYear1Monthly, 0);

// ── 상환 스케줄 ──
let sc = c.buildLoanSchedule({ principal: 10000, years: 30, rate: 4 });
near(sc.monthlyByYear[1], pmt(10000, 4, 360), 1e-6, '균등 상환액');
near(sc.remainingByYear[30], 0, 1e-6, '만기 잔액');
near(sc.remainingByYear[10], c.calcRemainingPrincipal(10000, 4, 360, 120), 1e-6, '10년 잔액');
// 체증식: HF 공개 예시(보금자리 3억·4.6%·40년 — 1회 약 117만, 60회 약 124만, 첫 10년 부담 1,528만 감소) 재현
sc = c.buildLoanSchedule({ principal: 30000, years: 40, rate: 4.6, graduated: true });
const first10 = sc.monthlyByYear.slice(1, 11).reduce((a, b) => a + b, 0) * 12;
near(pmt(30000, 4.6, 480) * 120 - first10, 1528, 2, 'HF 예시 첫 10년 감소');
near(sc.monthlyByYear[1], 117.2 * (1 + 0.000985 * 5.5), 0.1, 'HF 예시 1년 차 평균');
near(sc.monthlyByYear[5] * 12 - sc.monthlyByYear[4] * 12, 117.2 * 0.000985 * 144, 0.5, '매달 같은 금액씩 증가');
near(sc.remainingByYear[40], 0, 1e-6, '체증식 만기 잔액');
// 금리가 높아 1회차가 이자보다 작아지면 증가율을 낮춰 원금이 늘지 않게 함
sc = c.buildLoanSchedule({ principal: 30000, years: 40, rate: 5.45, graduated: true });
assert.ok(sc.remainingByYear[1] <= 30000, '체증식 원금 증가 없음');
near(sc.remainingByYear[40], 0, 1e-6, '체증식 만기 잔액(고금리)');
sc = c.buildLoanSchedule({ principal: 10000, years: 30, rate: 3, rateAfter: 4, changeYear: 5 });
near(sc.monthlyByYear[6], pmt(c.calcRemainingPrincipal(10000, 3, 360, 60), 4, 300), 1e-6, '금리 변경 후 재산정');

// 실수령 추정 (일반적인 실수령표 범위 확인)
near(c.estimateNetMonthly(3000), 222, 5);
near(c.estimateNetMonthly(5000), 352, 5);
near(c.estimateNetMonthly(7200), 490, 5);
assert.equal(c.estimateNetMonthly(0), 0);

// ── 공유 링크: 기본값과 다른 항목만 담음 ──
const DEFAULTS = {
  ...base, appliances: [
    { id: 'fridge', name: '냉장고', price: 280, checked: true },
    { id: 'tv', name: 'TV', price: 200, checked: false },
    { id: 'dish', name: '식기세척기', price: 135, checked: true }
  ]
};
const fresh = () => ({ ...DEFAULTS, appliances: DEFAULTS.appliances.map(a => ({ ...a })) });
const strip = (s) => ({ ...s, appliances: s.appliances.map(({ name, price, checked, custom }) => ({ name, price, checked, custom: !!custom })) });

assert.equal(c.encodeShareQuery(fresh(), fresh()), '');
assert.equal(c.encodeShareQuery({ ...fresh(), price: 37500, interior: 3600 }, fresh()), 'p=37500&i=3600&v=2');

const changed = {
  ...fresh(),
  price: 41000, loanType: 'bogeum', repayType: 'graduated', term: 40, cash: 15500,
  salary1: 5200, newlywed: false, firstTimeTax: false,
  age: 37, children: 2, netAsset: 31500, debtMonthly: 35, newborn: true,
  region: 'capital', fundRateType: 'fixed', subscription: 10, bankRate: 4.65, bankRateType: 'mixed',
  appliances: [
    { id: 'fridge', name: '냉장고', price: 300, checked: true },
    { id: 'tv', name: 'TV', price: 200, checked: true },
    { id: 'dish', name: '식기세척기', price: 135, checked: false },
    { id: 'c0', name: 'TV, 65"_특가.세일', price: 210.5, checked: true, custom: true },
    { id: 'c1', name: '안마의자', price: 300, checked: false, custom: true }
  ]
};
const query = c.encodeShareQuery(changed, fresh());
assert.ok(query.length < 300, query);
assert.deepEqual(strip(c.decodeShareQuery(query, fresh())), strip(changed));

// 잘못된 입력: 범위 밖은 보정, 모르는 값·깨진 항목은 무시
let d = c.decodeShareQuery('v=2&p=999999&t=zz&y=35&s1=abc&ag=12.7&k=2.6&sb=7&rg=x&a=nope.-dish.fridge_x&x=garbage&x=-5_&x=99999_비싼거', fresh());
assert.equal(d.price, 90000);
assert.equal(d.loanType, 'didimdol');
assert.equal(d.term, 30);
assert.equal(d.salary1, base.salary1);
assert.equal(d.age, 19);
assert.equal(d.children, 3);
assert.equal(d.subscription, 0);
assert.equal(d.region, 'seoul');
assert.equal(d.appliances.find(a => a.id === 'dish').checked, false);
assert.equal(d.appliances.find(a => a.id === 'fridge').price, 280);
const customsOut = d.appliances.filter(a => a.custom);
assert.equal(customsOut.length, 1);
assert.equal(customsOut[0].price, 1000);

// 예전 링크(버전 표시 없음): 링크에 없는 항목은 당시 기본값(혼합·신용 4.7%)으로 복원
d = c.decodeShareQuery('p=45000', fresh());
assert.equal(d.price, 45000);
assert.equal(d.loanType, 'mix');
assert.equal(d.creditRate, 4.7);
d = c.decodeShareQuery('p=45000&t=d&cr=5.5', fresh());
assert.equal(d.loanType, 'didimdol');
assert.equal(d.creditRate, 5.5);
assert.equal(c.decodeShareQuery(c.encodeShareQuery({ ...fresh(), price: 45000 }, fresh()), fresh()).loanType, fresh().loanType);
assert.equal(c.decodeShareQuery('fbclid=abc', fresh()).loanType, fresh().loanType); // 공유 키가 없으면 예전 링크로 보지 않음

// 현금은 cs, 예전 신용대출 금액(c)은 자동 계산으로 바뀌어 무시 — c 만 있어도 예전 링크로 봄
assert.equal(c.encodeShareQuery({ ...fresh(), cash: 15000 }, fresh()), 'cs=15000&v=2');
d = c.decodeShareQuery('c=3000', fresh());
assert.equal(d.loanType, 'mix');
assert.equal(d.credit, undefined);
assert.equal(c.decodeShareQuery('v=2&c=3000&cs=-5', fresh()).cash, 0);

// 방공제 구간별 지역 코드
assert.deepEqual(['c2', 'c3', 'sj', 'mt'].map(code => c.decodeShareQuery(`v=2&rg=${code}`, fresh()).region),
  ['capitalMid', 'capitalOuter', 'sejong', 'metro']);

// 예전 링크: 금리 키(dr·br)는 무시, cp=0 은 지방, t=m 은 혼합
d = c.decodeShareQuery('dr=3.5&br=4.5&cp=0&t=m', fresh());
assert.equal(d.region, 'other');
assert.equal(d.loanType, 'mix');
assert.equal(d.dr, undefined);

// 직접 추가 항목 개수·길이 제한, 제어·방향 문자 제거 (카톡 요약 줄 위조 방지)
d = c.decodeShareQuery(new URLSearchParams(Array(15).fill(['x', '1_가'])).toString(), fresh());
assert.equal(d.appliances.filter(a => a.custom).length, 10);
d = c.decodeShareQuery(new URLSearchParams([['x', `1_${'가'.repeat(50)}`], ['x', '0_x\n▶ 필요 현금: 0원']]).toString(), fresh());
assert.equal(d.appliances.filter(a => a.custom)[0].name.length, 20);
assert.equal(d.appliances.filter(a => a.custom)[1].name, 'x ▶ 필요 현금: 0원');
assert.equal(c.sanitizeApplianceName('‮abc⁦'), 'abc');
assert.equal(c.sanitizeApplianceName('  \t\n '), '');

console.log('ok');
