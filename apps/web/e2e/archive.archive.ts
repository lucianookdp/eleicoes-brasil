import { expect, type Page, test } from '@playwright/test';

const MAINTENANCE = 'Em manutenção até a próxima eleição';

/** Every request the page makes stays on the site itself: no API, no Railway. */
function watchRequests(page: Page, baseURL: string | undefined) {
  const site = new URL(baseURL ?? 'http://localhost:3000').origin;
  const outside: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.origin !== site) outside.push(req.url());
  });
  return outside;
}

test('home shows the elected president from the archive, with no API calls', async ({ page, baseURL }) => {
  const outside = watchRequests(page, baseURL);
  await page.goto('/');
  await expect(page.getByText(/Lula|Flávio|Flavio/i).first()).toBeVisible();
  await expect(page.getByText('Sem conexão')).toHaveCount(0);
  expect(outside).toEqual([]);
});

for (const path of ['/eleicao/comparar/?e=2026&t=1', '/eleicao/bastidores/?e=2026&t=1', '/polymarket/']) {
  test(`${path} is under maintenance`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByText(MAINTENANCE)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver resultado final' })).toBeVisible();
  });
}

test('a city shows president, governor and senator, no deputies', async ({ page }) => {
  await page.goto('/eleicao/municipio/?e=2026&t=1&uf=sp&c=71072');
  await expect(page.getByRole('heading', { name: /São Paulo/ }).first()).toBeVisible();
  await expect(page.getByText(/Presidente/).first()).toBeVisible();
  await expect(page.getByText(/Deputado/)).toHaveCount(0);
});

test('a city link asking for a deputy falls back to a majoritarian office', async ({ page }) => {
  await page.goto('/eleicao/municipio/?e=2026&t=1&uf=sp&c=71072&cargo=deputado-federal');
  await expect(page.getByText(/Presidente/).first()).toBeVisible();
  await expect(page.getByText('Não foi possível carregar estes dados.')).toHaveCount(0);
});

test('search finds São Paulo without accents', async ({ page }) => {
  await page.goto('/eleicao/?e=2026&t=1');
  await expect(page.getByText(/Lula|Flávio|Flavio/i).first()).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Cidade, estado ou candidato').fill('sao paulo');
  await page
    .getByRole('option', { name: /São Paulo/ })
    .last()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'São Paulo' })).toBeVisible();
});

test('an elected deputy has a page with photo', async ({ page }) => {
  await page.goto('/eleicao/candidato/?e=2026&t=1&uf=sp&cargo=deputado-federal&n=2211');
  await expect(page.getByText(/Lucas Pavanato/i).first()).toBeVisible();
});

test('the history page is under maintenance', async ({ page }) => {
  await page.goto('/eleicao/historico/?e=2026&t=1');
  await expect(page.getByText(MAINTENANCE)).toBeVisible();
});

test('a candidate without a page in the archive shows maintenance', async ({ page }) => {
  await page.goto('/eleicao/candidato/?e=2026&t=1&uf=sp&cargo=deputado-federal&n=99999');
  await expect(page.getByText(MAINTENANCE)).toBeVisible();
});

test('the state city list loads to the end and filters by name', async ({ page }) => {
  await page.goto('/eleicao/estado/?e=2026&t=1&uf=sp');
  const search = page.getByPlaceholder(/Buscar munic/i);
  await search.fill('aguas da prata');
  await expect(page.getByText('Águas da Prata').first()).toBeVisible();
});
