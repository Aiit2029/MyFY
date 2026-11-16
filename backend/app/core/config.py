"""应用配置，通过 pydantic-settings 读取环境变量 / .env。"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # 基础
    app_name: str = "Fecify Backend"
    api_v1_prefix: str = "/apimanager/api"
    debug: bool = True

    # 数据库（默认连本机 MySQL 8.0，用 root 无密码仅限本地开发；生产务必改）
    db_host: str = "127.0.0.1"
    db_port: int = 3306
    db_user: str = "root"
    db_password: str = ""
    db_name: str = "fecify"
    db_charset: str = "utf8mb4"
    database_url: str | None = None  # Explicit override, including isolated test databases.

    # 鉴权
    jwt_secret: str = "CHANGE_ME_IN_PRODUCTION"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24  # 24h

    # 图片上传
    upload_max_size_bytes: int = 2048 * 1024  # 2048 KB，对应 HAR 里 upload_img_max_size=2048
    upload_allow_types: tuple[str, ...] = (
        "image/gif",
        "image/jpeg",
        "image/png",
        "image/webp",
    )
    upload_dir: str = "uploads"

    # Outbound image migration is opt-in; exact trusted DNS hostnames only (no wildcard).
    image_migration_enabled: bool = False
    image_migration_allowed_hosts: tuple[str, ...] = ()

    # 支付回调签名（HMAC-SHA256，密钥从网关/后台获取；生产必须替换）
    payment_webhook_secret: str = "CHANGE_ME_WEBHOOK_SECRET"

    @property
    def sqlalchemy_url(self) -> str:
        if self.database_url:
            return self.database_url
        return (
            f"mysql+pymysql://{self.db_user}:{self.db_password}"
            f"@{self.db_host}:{self.db_port}/{self.db_name}?charset={self.db_charset}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
