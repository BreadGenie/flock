import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('signed-out pilot member link redirects to login and returns as a member', async ({page}) => {
  const state=JSON.parse(readFileSync('.dev/suite-pilot/private/accounts.json','utf8'));
  await page.goto(state.url);
  await expect(page.locator('#login_email')).toBeVisible({timeout:5000});
  const [user,password]=Object.entries(state.accounts)[0];
  await page.locator('#login_email').fill(user);
  await page.locator('#login_password').fill(String(password));
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Group call',exact:true})).toBeVisible();
  await expect(page.getByLabel('Guest display name')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Call management'})).toBeVisible();
});


test('explicit guest link keeps the enabled guest lobby available', async ({page}) => {
  const state=JSON.parse(readFileSync('.dev/suite-pilot/private/accounts.json','utf8'));
  await page.goto(state.url+'?guest=1');
  await expect(page.getByLabel('Guest display name')).toBeVisible();
  await expect(page.locator('#login_email')).toHaveCount(0);
});
