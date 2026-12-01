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
// 보금자리론 신혼은 부부 중 소득 있는 1명이 7,000 이하면 가능 (2026.10.19~), 디딤돌은 합산 유지
m = run({ salary1: 6000, salary2: 3000 });
assert.equal(m.didimPrincipal, 0);
assert.equal(m.bogeumPrincipal, Math.floor(53500 * 0.7));
assert.equal(m.eligibility.bogeumSingleIncome, 'salary1');                 // 둘 다 7,000 이하면 고소득 쪽
assert.equal(run({ salary1: 7500, salary2: 3000 }).eligibility.bogeumSingleIncome, 'salary2');
assert.equal(run({ salary1: 8000, salary2: 7500 }).mortgageTotal, 0);
assert.equal(run({ salary1: 9000, salary2: 0 }).mortgageTotal, 0);        // 소득 0인 배우자는 1인 기준 불가
assert.equal(run({ salary1: 6000, salary2: 3000, newlywed: false }).mortgageTotal, 0); // 비신혼은 합산만
assert.equal(run({}).eligibility.bogeumSingleIncome, null);               // 합산으로 통과하면 1인 기준 불필요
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

// 직접 추가 가전: 직렬화 왕복
// 공유 링크: 기본값만 다른 항목만 담음
const DEFAULTS = {
  ...base, price: 50000, credit: 2000, appliances: [
    { id: 'fridge', name: '냉장고', price: 280, checked: true },
    { id: 'tv', name: 'TV', price: 200, checked: false },
    { id: 'dish', name: '식기세척기', price: 135, checked: true }
  ]
};
const fresh = () => ({ ...DEFAULTS, appliances: DEFAULTS.appliances.map(a => ({ ...a })) });
const strip = (s) => ({ ...s, appliances: s.appliances.map(({ name, price, checked, custom }) => ({ name, price, checked, custom: !!custom })) });

assert.equal(c.encodeShareQuery(fresh(), fresh()), '');
assert.equal(c.encodeShareQuery({ ...fresh(), price: 37500, interior: 3600 }, fresh()), 'p=37500&i=3600');

const changed = {
  ...fresh(),
  price: 41000, loanType: 'bogeum', repayType: 'graduated', term: 40,
  bogeumRate: 4.35, salary1: 5200, newlywed: false, firstTimeTax: false,
  appliances: [
    { id: 'fridge', name: '냉장고', price: 300, checked: true },
    { id: 'tv', name: 'TV', price: 200, checked: true },
    { id: 'dish', name: '식기세척기', price: 135, checked: false },
    { id: 'c0', name: 'TV, 65"_특가.세일', price: 210.5, checked: true, custom: true },
    { id: 'c1', name: '안마의자', price: 300, checked: false, custom: true }
  ]
};
const query = c.encodeShareQuery(changed, fresh());
assert.ok(query.length < 200, query);
assert.deepEqual(strip(c.decodeShareQuery(query, fresh())), strip(changed));

// 디딤돌 포함 상품이면 체증식은 링크에 남기지 않음
assert.ok(!c.encodeShareQuery({ ...fresh(), repayType: 'graduated' }, fresh()).includes('r='));

// 잘못된 입력: 범위 밖은 보정, 모르는 값·깨진 항목은 무시
let d = c.decodeShareQuery('p=999999&t=zz&y=35&s1=abc&a=nope.-dish.fridge_x&x=garbage&x=-5_&x=99999_비싼거', fresh());
assert.equal(d.price, 90000);
assert.equal(d.loanType, 'mix');
assert.equal(d.term, 30);
assert.equal(d.salary1, base.salary1);
assert.equal(d.appliances.find(a => a.id === 'dish').checked, false);
assert.equal(d.appliances.find(a => a.id === 'fridge').price, 280);
const customsOut = d.appliances.filter(a => a.custom);
assert.equal(customsOut.length, 1);
assert.equal(customsOut[0].price, 1000);

// 직접 추가 항목 개수·길이 제한, 제어·방향 문자 제거 (카톡 요약 줄 위조 방지)
d = c.decodeShareQuery(new URLSearchParams(Array(15).fill(['x', '1_가'])).toString(), fresh());
assert.equal(d.appliances.filter(a => a.custom).length, 10);
d = c.decodeShareQuery(new URLSearchParams([['x', `1_${'가'.repeat(50)}`], ['x', '0_x\n▶ 필요 현금: 0원']]).toString(), fresh());
assert.equal(d.appliances.filter(a => a.custom)[0].name.length, 20);
assert.equal(d.appliances.filter(a => a.custom)[1].name, 'x ▶ 필요 현금: 0원');
assert.equal(c.sanitizeApplianceName('‮abc⁦'), 'abc');
assert.equal(c.sanitizeApplianceName('  \t\n '), '');

console.log('ok');
