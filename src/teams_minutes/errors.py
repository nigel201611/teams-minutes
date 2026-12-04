class TeamsMinutesError(RuntimeError):
    """Base class for user-facing errors."""


class ConfigError(TeamsMinutesError):
    """Invalid or missing configuration (provider, API key, paths...)."""


class PipelineError(TeamsMinutesError):
    """A processing step failed."""


class RecordError(TeamsMinutesError):
    """Audio recording failed."""
