// Offline DEV-R10A sensitivity model. No API calls or credentials.
const rate = 160.66;
const days = 30;
const growth = 0.25 * 0.00051 * 1.22; // GB gained per MAU per month, including backup/quarantine.
const units = 1_000_000;
const cases = [
  [100, 1663, 899441, 78748],
  [500, 2943, 1160625, 86428],
  [1000, 4543, 1547105, 96028],
  [5000, 17343, 4638945, 172828],
  [10000, 33343, 8503745, 268828],
  [50000, 161343, 39422145, 1036828],
  [100000, 321343, 78070145, 1996828],
];
const adScenarios = [
  {
    name: 'conservative',
    dailyShare: 0.15,
    minutes: 4,
    opportunities: 1,
    eligible: 0.55,
    consent: 0.65,
    fill: 0.5,
    valid: 0.95,
    androidEcpm: 20,
    iosEcpm: 30,
  },
  {
    name: 'reference',
    dailyShare: 0.2,
    minutes: 7,
    opportunities: 2,
    eligible: 0.7,
    consent: 0.8,
    fill: 0.7,
    valid: 0.98,
    androidEcpm: 45,
    iosEcpm: 65,
  },
  {
    name: 'optimistic',
    dailyShare: 0.25,
    minutes: 10,
    opportunities: 3,
    eligible: 0.8,
    consent: 0.9,
    fill: 0.85,
    valid: 0.99,
    androidEcpm: 85,
    iosEcpm: 115,
  },
];

const over = (actual, included) => Math.max(0, actual - included);
const yen = (dollars) => Math.round(dollars * rate);
const round = (n, digits = 2) => Number(n.toFixed(digits));

function costs(mau, requests, read, write) {
  const req = requests * days;
  const logsGb = (req * 1000) / 1e9;
  const d1Gb = 0.2 + mau * 0.00004;
  const workers =
    5 +
    (over(req, 10 * units) * 0.3) / units +
    (over(req * 8, 30 * units) * 0.02) / units;
  const db =
    (over(read * days, 25_000 * units) * 0.001) / units +
    over(write * days, 50 * units) / units +
    over(d1Gb, 5) * 0.75;
  const logs = over(logsGb, 50) * 0.25 + over((logsGb * 7) / 30, 10) * 0.1;
  const newGb = mau * growth;
  const r2At = (month) => over(Math.ceil(newGb * (month - 0.5)), 10) * 0.015;
  const classA = mau;
  const classB = Math.round(mau * 5.4);
  const r2Requests =
    Math.ceil(over(classA, units) / units) * 4.5 +
    Math.ceil(over(classB, 10 * units) / units) * 0.36;
  // 35% of users authenticate in the month. A second scenario shows full adoption.
  const firebase = (authenticated) => over(authenticated, 50_000) * 0.0055;
  const nodeAncillary = 1; // Budget placeholder, never a provider quote.
  const minimumUsd =
    workers +
    db +
    logs +
    r2At(1) +
    r2Requests +
    nodeAncillary +
    firebase(Math.round(mau * 0.35));
  const expansionUsd =
    workers +
    db +
    logs +
    r2At(12) +
    r2Requests +
    nodeAncillary +
    firebase(Math.round(mau * 0.6));
  const storage = [1, 12, 36, 60].map((month) => {
    let cumulative = 0;
    for (let m = 1; m <= month; m++) cumulative += r2At(m);
    return {
      month,
      gb: round(newGb * month),
      monthlyCostYen: yen(r2At(month)),
      cumulativeYen: yen(cumulative),
    };
  });
  return {
    d1Gb: round(d1Gb),
    logsGb: round(logsGb),
    classA,
    classB,
    storage,
    freeAdmitted:
      requests <= 80_000 &&
      read <= 4_000_000 &&
      write <= 80_000 &&
      d1Gb <= 0.4 &&
      newGb <= 8 &&
      mau * 0.8 <= 160,
    minimumYen: yen(minimumUsd),
    expansionYen: Math.ceil(expansionUsd * rate * 1.1 * 1.25),
    taxSensitivityYen: yen(minimumUsd * 0.1),
    fullAuthenticationAdditionalYen: yen(
      firebase(mau) - firebase(Math.round(mau * 0.35)),
    ),
    components: Object.fromEntries(
      Object.entries({
        workers,
        db,
        logs,
        r2: r2At(1) + r2Requests,
        nodeAncillary,
      }).map(([name, usd]) => [name, yen(usd)]),
    ),
  };
}

function ads(mau, plan, serverCost) {
  const dau = mau * plan.dailyShare;
  const requests =
    dau * days * plan.opportunities * plan.eligible * plan.consent;
  const impressions = requests * plan.fill * plan.valid;
  const ecpm = plan.androidEcpm * 0.55 + plan.iosEcpm * 0.45;
  const earnings = (impressions / 1000) * ecpm;
  return {
    scenario: plan.name,
    dau,
    requests: Math.round(requests),
    impressions: Math.round(impressions),
    ecpm: round(ecpm),
    earnings: Math.round(earnings),
    directYen: 0,
    net: Math.round(earnings - serverCost),
    coverage: round((earnings / serverCost) * 100, 1),
    breakEvenMauAtThisCost: Math.ceil(serverCost / (earnings / mau)),
    monthsToPayoutThreshold: Math.ceil(8000 / earnings),
  };
}

const result = cases.map(([mau, workerRequests, d1Read, d1Write]) => {
  const cost = costs(mau, workerRequests, d1Read, d1Write);
  return {
    mau,
    workerRequests,
    d1Read,
    d1Write,
    cost,
    revenue: adScenarios.map((plan) => ads(mau, plan, cost.minimumYen)),
  };
});
console.log(JSON.stringify({ rate, days, adScenarios, result }, null, 2));
