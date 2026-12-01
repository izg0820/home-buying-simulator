// 계산 로직 회귀 확인 (node test.js)
const assert = require('node:assert/strict');
const c = require('./calc.js');

const base = {
  price: 53500, firstTimeTax: true, brokerVat: true, interior: 0,
  loanType: 'mix', repayType: 'equal', term: 30,
  didimRate: 3.8, bogeumRate: 4.85, credit: 3500, creditRate: 4.7,
  salary1: 4500, salary2: 3500, newlywed: true, capital: true,
  appliances: [{ checked: true, price: 1180 }]
};
const run = (patch) => c.computeMetrics({ ...base, ...patch });

// 원본 시뮬레이터 조건과 동일한 결과
let m = run({});
assert.equal(m.didimPrincipal, 32000);
assert.equal(m.bogeumPrincipal, 5450);
assert.equal(Math.round(m.monthlyFirstYearTotal), 243);
assert.equal(Math.round(m.monthlyAfter5), 178);

// 6억 경계는 대상, 초과는 정책대출 0
assert.equal(run({ price: 60000 }).mortgageTotal, 42000);
m = run({ price: 65000 });
assert.equal(m.mortgageTotal, 0);
assert.equal(m.eligibility.reasons.length, 1);

// 소득 기준: 신혼 8,500 / 생애최초 7,000
assert.equal(run({ salary1: 6000, salary2: 3000 }).mortgageTotal, 0);
assert.equal(run({ newlywed: false }).mortgageTotal, 0);
assert.equal(run({ newlywed: false, salary1: 4000, salary2: 3000 }).didimPrincipal, 24000);

// 비수도권 LTV 80%
assert.equal(run({ capital: false }).mortgageTotal, Math.floor(53500 * 0.8));

// 보금자리 단독 한도 4.2억
assert.equal(run({ loanType: 'bogeum', price: 60000, capital: false }).bogeumPrincipal, 42000);

// 체증식 1년 차는 균등보다 낮음
m = run({ loanType: 'bogeum', repayType: 'graduated' });
assert.ok(m.monthlyFirstYearTotal < m.equalFirst5Monthly);

// 실수령 추정 (일반적인 실수령표 범위 확인)
const near = (v, target, tol) => assert.ok(Math.abs(v - target) <= tol, `${v} vs ${target}`);
near(c.estimateNetMonthly(3000), 222, 5);
near(c.estimateNetMonthly(5000), 352, 5);
near(c.estimateNetMonthly(7200), 490, 5);
assert.equal(c.estimateNetMonthly(0), 0);

console.log('ok');
