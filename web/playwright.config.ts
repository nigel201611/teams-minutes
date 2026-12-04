import { defineConfig, devices } from "@playwright/test";

// E2E 配置移植自 payfi-fe（exio-payfi-fe/playwright.config.ts）：
// - Chrome 使用系统安装的浏览器（channel: "chrome"），无需 `playwright install` 下载
// - 本地 dev server 首次访问路由需要按需编译，默认 5s 断言 / 30s 用例超时不够
// - teams-minutes 是本地单用户应用，无登录与验证码，因此没有 setup 认证项目
// - E2E 用独立端口 3100：3000 常被本机其他项目（如 payfi-fe）的 dev server 占用，
//   reuseExistingServer 会误连到别的应用
const E2E_WEB_PORT = 3100;
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-reports/e2e-results",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [["html", { outputFolder: "./test-reports/e2e-report" }]],
  timeout: 60000,
  expect: { timeout: 30000 },
  use: {
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    channel: "chrome",
    actionTimeout: 15000,
    navigationTimeout: 90000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${E2E_WEB_PORT}` },
    },
  ],
  webServer: [
    {
      // FastAPI：API + SSE，/api/health 作为就绪探测
      command: "cd .. && uv run teams-minutes serve --port 8765",
      url: "http://127.0.0.1:8765/api/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      // Next.js dev server；web/.env.development 已把 API 指向 8765
      command: `npx next dev -p ${E2E_WEB_PORT}`,
      url: `http://localhost:${E2E_WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
