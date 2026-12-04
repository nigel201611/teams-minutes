/**
 * E2E 测试配置（结构对齐 payfi-fe 的 e2e/config.ts）
 *
 * teams-minutes 无登录，不需要凭据；这里统一收口可覆盖的服务地址，
 * 便于 CI 或自定义端口下运行。
 */
export const API_BASE = process.env.E2E_API_BASE ?? "http://127.0.0.1:8765";
// E2E 专用端口，避免与占用 3000 的其他本地项目冲突（见 playwright.config.ts）
export const WEB_BASE = process.env.E2E_WEB_BASE ?? "http://localhost:3100";
