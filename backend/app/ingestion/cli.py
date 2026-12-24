"""Ingestion CLI: ``python -m app.ingestion.cli --source file --path <caminho>``.

Exit codes: 0 = SUCCESS/PARTIAL, 1 = run FAILED or fatal error, 2 = invalid usage or
missing file, 3 = source not implemented yet (``--source web`` arrives in US-06).
"""

import argparse
import json
import logging
import sys
from collections.abc import Sequence
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_engine
from app.ingestion.loader import (
    STATUS_PARTIAL,
    STATUS_SUCCESS,
    IngestionFailedError,
    ingest_file,
)

EXIT_OK = 0
EXIT_FAILED = 1
EXIT_USAGE = 2
EXIT_NOT_IMPLEMENTED = 3

WEB_NOT_IMPLEMENTED_MESSAGE = (
    "Erro: --source web ainda nao esta disponivel; a extracao web sera implementada na "
    "US-06. Use --source file --path <caminho>."
)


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
        help="origem dos dados: 'file' (arquivo .xlsx local) ou 'web' (prevista na US-06)",
    )
    parser.add_argument(
        "--path",
        type=Path,
        help="caminho do arquivo .xlsx (obrigatorio com --source file)",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.source == "web":
        print(WEB_NOT_IMPLEMENTED_MESSAGE, file=sys.stderr)
        return EXIT_NOT_IMPLEMENTED

    path: Path | None = args.path
    if path is None:
        parser.print_usage(sys.stderr)
        print("Erro: --path e obrigatorio quando --source file.", file=sys.stderr)
        return EXIT_USAGE
    if not path.is_file():
        print(f"Erro: arquivo nao encontrado: {path}", file=sys.stderr)
        return EXIT_USAGE

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s"
    )
    try:
        with Session(get_engine()) as session:
            summary = ingest_file(session, path)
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
