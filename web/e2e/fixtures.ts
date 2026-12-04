/**
 * 自定义 test fixture（结构对齐 payfi-fe 的 e2e/fixtures.ts）
 *
 * payfi-fe 在这里拦截阿里云验证码 SDK；teams-minutes 没有登录与验证码，
 * 直接透传。后续需要全局 stub（如 mock LLM 响应）时在 base.extend 内扩展。
 */
import { test as base, expect } from "@playwright/test";

export const test = base.extend({});
export { expect };
