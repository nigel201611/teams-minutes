.PHONY: install test web dev-api dev-web

install:
	uv venv --python 3.12
	uv pip install -e ".[dev,record]"

test:
	uv run pytest

# Build the Next.js static export and copy it into the Python package.
web:
	npm --prefix web install
	npm --prefix web run build
	rm -rf src/teams_minutes/web_dist
	cp -R web/out src/teams_minutes/web_dist

dev-api:
	uv run teams-minutes serve --port 8765

dev-web:
	npm --prefix web run dev
