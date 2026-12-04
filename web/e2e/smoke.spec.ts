/**
 * 冒烟用例：验证 Playwright 配置与前后端联通是否正常。
 */
import { test, expect } from "./fixtures";
import { API_BASE } from "./config";

test.describe("冒烟", () => {
  test("首页渲染标题、上传区与历史会议", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Teams 会议纪要" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "上传会议文件" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "历史会议" })).toBeVisible();
  });

  test("设置页 Tab 切换", async ({ page }) => {
    await page.goto("/settings/");
    await expect(page.getByRole("heading", { name: "设置", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "大模型" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("heading", { name: "默认设置" })).toBeVisible();
    await page.getByRole("tab", { name: "语音转写" }).click();
    await expect(page.getByRole("heading", { name: "语音转写（ASR）" })).toBeVisible();
    await page.getByRole("tab", { name: "数据目录" }).click();
    await expect(page.getByRole("heading", { name: "数据目录" })).toBeVisible();
  });

  test("/api/health 正常", async ({ request }) => {
    const res = await request.get(`${API_BASE}/api/health`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.asr_backends)).toBe(true);
  });
});
