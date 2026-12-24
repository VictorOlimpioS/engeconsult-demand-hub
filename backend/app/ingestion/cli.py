"""Ingestion CLI: ``python -m app.ingestion.cli --source <file|web> [--path <caminho>]``.

Exit codes: 0 = SUCCESS/PARTIAL, 1 = run FAILED or fatal error, 2 = invalid usage,
missing file, or missing PORTAL_* configuration.
"""

import argparse
import json
import logging
import sys
import tempfile
from collections.abc import Sequence
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_engine
from app.ingestion.loader import (
    STATUS_PARTIAL,
    STATUS_SUCCESS,
    IngestionFailedError,
    IngestionSummary,
    ingest_file,
)
from app.ingestion.web_extractor import (
    PortalConfig,
    PortalConfigError,
    WebExtractionError,
    download_portal_spreadsheet,
)

EXIT_OK = 0
EXIT_FAILED = 1
EXIT_USAGE = 2


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.ingestion.cli",
        description=(
            "Pipeline de ingestao idempotente da planilha de demandas (aba 'Projetos'): "
            "saneamento, upsert por ITEM e quarentena de linhas invalidas."
        ),
    )
    parser.add_argument(
        "--source",
        choices=("file", "web"),
        required=True,
        help=(
            "origem dos dados: 'file' (arquivo .xlsx local) ou "
            "'web' (download autenticado do portal)"
        ),
    )
    parser.add_argument(
        "--path",
        type=Path,
        help="caminho do arquivo .xlsx (obrigatorio com --source file)",
    )
    return parser


def _run_ingestion(path: Path, *, source_name: str | None = None) -> IngestionSummary:
    with Session(get_engine()) as session:
        return ingest_file(session, path, source_name=source_name)


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s"
    )

    try:
        if args.source == "web":
            try:
                portal_config = PortalConfig.from_settings(get_settings())
            except PortalConfigError as exc:
                print(f"Erro: {exc}", file=sys.stderr)
                return EXIT_USAGE

            content = download_portal_spreadsheet(portal_config)
            with tempfile.TemporaryDirectory(prefix="engeconsult-web-") as tmp_dir:
                downloaded_path = Path(tmp_dir) / "download.xlsx"
                downloaded_path.write_bytes(content)
                summary = _run_ingestion(downloaded_path, source_name="web")
        else:
            path: Path | None = args.path
            if path is None:
                parser.print_usage(sys.stderr)
                print("Erro: --path e obrigatorio quando --source file.", file=sys.stderr)
                return EXIT_USAGE
            if not path.is_file():
                print(f"Erro: arquivo nao encontrado: {path}", file=sys.stderr)
                return EXIT_USAGE
            summary = _run_ingestion(path)
    except WebExtractionError as exc:
        print(f"Erro: falha na extracao web: {exc}", file=sys.stderr)
        return EXIT_FAILED
    except IngestionFailedError as exc:
        print(f"Erro: ingestao falhou (run_id={exc.run_id}): {exc.reason}", file=sys.stderr)
        return EXIT_FAILED
    except SQLAlchemyError as exc:
        print(f"Erro: falha de banco de dados ({type(exc).__name__}).", file=sys.stderr)
        return EXIT_FAILED

    print(json.dumps(summary.as_dict(), indent=2))
    return EXIT_OK if summary.status in (STATUS_SUCCESS, STATUS_PARTIAL) else EXIT_FAILED


if __name__ == "__main__":
    sys.exit(main())
