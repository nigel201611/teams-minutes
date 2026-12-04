import pytest

from teams_minutes.config import default_config


@pytest.fixture
def cfg(tmp_path):
    config = default_config()
    config["paths"]["data_dir"] = str(tmp_path / "data")
    config["llm"]["provider"] = "mock"
    return config
