import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  srcDir: "src",
  outDir: "dist",
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  // 开发模式（npm run dev）的 dev server 端口；默认会从 3000 起找空闲端口
  dev: {
    server: { port: 5000 },
  },
  manifest: {
    name: "Teams 会议纪要",
    description: "抓取 Microsoft Teams 网页版实时字幕，调用大模型生成结构化会议纪要。数据仅保存在本机。",
    homepage_url: "https://github.com/nigel201611/teams-minutes",
    minimum_chrome_version: "116",
    permissions: ["storage", "unlimitedStorage", "sidePanel", "scripting"],
    host_permissions: [
      "https://teams.microsoft.com/*",
      "https://teams.cloud.microsoft/*",
      "https://teams.live.com/*",
      "https://api.deepseek.com/*",
      "https://api.openai.com/*",
      "https://api.anthropic.com/*",
      "http://127.0.0.1/*",
      "http://localhost/*",
    ],
    optional_host_permissions: ["https://*/*"],
    action: { default_title: "打开 Teams 纪要侧边栏" },
    icons: {
      16: "icons/icon16.png",
      32: "icons/icon32.png",
      48: "icons/icon48.png",
      128: "icons/icon128.png",
    },
  },
});
