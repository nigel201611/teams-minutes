.PHONY: install test test-e2e web wheel clean dev-api dev-web

install:
	uv venv --python 3.12
	uv pip install -e ".[dev,record]"

test:
	uv run pytest

# Playwright E2E（web/playwright.config.ts）：复用已运行的 8765 服务，
# 并自动在 3100 拉起 Next dev。
test-e2e:
	npm --prefix web run test:e2e

# Build the Next.js static export and copy it into the Python package.
# prune-next-export.mjs removes Pages Router runtime chunks and the legacy
# nomodule polyfill bundle that a pure App Router export emits but never loads
# (see the script for details). KEEP_LEGACY_POLYFILLS=1 keeps the polyfill.
web:
	npm --prefix web install
	NEXT_TELEMETRY_DISABLED=1 npm --prefix web run build
	rm -rf src/teams_minutes/web_dist
	cp -R web/out src/teams_minutes/web_dist
	node scripts/prune-next-export.mjs src/teams_minutes/web_dist

# Build a wheel that embeds the pruned static UI. `build/` is a setuptools
# cache: leaving it in place would package a stale web_dist.
wheel: web
	rm -rf build dist
	uv build --wheel

clean:
	rm -rf build dist web/.next web/out src/teams_minutes/web_dist

dev-api:
	uv run teams-minutes serve --port 8765

dev-web:
	npm --prefix web run dev
