import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('운영자가 준비한 공연을 관객이 예매하고 좌석별로 입장한다', async ({ page, browser }, info) => {
  const email = process.env.DEMO_OPERATOR_EMAIL;
  const password = process.env.DEMO_OPERATOR_PASSWORD;
  expect(email, '로컬 운영자 이메일이 필요합니다').toBeTruthy();
  expect(password, '로컬 운영자 비밀번호가 필요합니다').toBeTruthy();
  await page.goto('/login');
  await page.getByLabel('이메일').fill(email!);
  await page.getByLabel('비밀번호').fill(password!);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/manage');
  await expect(page.getByRole('heading', { name: '공연 운영' })).toBeVisible();
  const title = `주말 공연 ${crypto.randomUUID().slice(0, 8)}`;
  await page.getByLabel('공연 이름').fill(title);
  await page.getByLabel('아티스트').fill('우리 팀');
  await page.getByLabel('공연 장소').fill('작은 홀');
  await page.getByLabel('공연 소개').fill('팀원과 만드는 작은 공연');
  await page.getByRole('button', { name: '공연 초안 만들기' }).click();
  await page.getByRole('button', { name: '회차 저장' }).click();
  await expect(page.getByText('48석', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: /공개 후/ }).check();
  await page.getByRole('button', { name: '공연 공개', exact: true }).click();
  await expect(page.getByText('공개 중', { exact: true })).toBeVisible();
  const publicHref = await page.getByRole('link', { name: '관객 화면 보기' }).getAttribute('href');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: `artifacts/operations-${info.project.name}.png`, fullPage: true });
  const audienceContext = await browser.newContext({ viewport: page.viewportSize()! });
  const audience = await audienceContext.newPage();
  try {
    await audience.goto(`${new URL(page.url()).origin}/signup`);
    await audience.getByLabel('닉네임').fill('관객');
    await audience.getByLabel('이메일').fill(`${crypto.randomUUID()}@example.com`);
    await audience.getByLabel('비밀번호').fill('Password123!');
    await audience.getByRole('button', { name: '가입하고 시작' }).click();
    await expect(audience).toHaveURL(/\/$/);
    await audience.goto(`${new URL(page.url()).origin}${publicHref}`);
    await audience.getByRole('button', { name: /예매하기/ }).click();
    await audience.getByRole('button', { name: /선택 가능/ }).first().click();
    await audience.getByRole('button', { name: '이 좌석으로 예매' }).click();
    await audience.getByRole('button', { name: /결제하기/ }).click();
    await expect(audience.getByRole('heading', { name: '예매 확정' })).toBeVisible();
    const key = await audience.getByTestId('reservation-key').innerText();
    await page.getByRole('link', { name: '입장 확인', exact: true }).click();
    await page.getByLabel('예약번호').fill(key);
    await page.getByRole('button', { name: '예약 조회' }).click();
    await page.getByRole('button', { name: '입장 처리' }).click();
    await expect(page.getByText('입장 완료', { exact: true })).toBeVisible();
    await audience.reload();
    await expect(audience.getByText(/입장 완료/)).toBeVisible();
    await expect(audience.getByRole('button', { name: '이 예약 취소' })).toHaveCount(0);
    await audience.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await audience.screenshot({ path: `artifacts/admission-${info.project.name}.png`, fullPage: true });
    for (const screen of [page, audience]) {
      expect(await screen.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const a11y = await new AxeBuilder({ page: screen }).analyze();
      expect(a11y.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
    }
  } finally { await audienceContext.close(); }
});
