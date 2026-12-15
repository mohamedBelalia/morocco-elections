"""Pipeline entry point — processes the Tafra files of data/raw/ (and nothing else).

    python -m pipeline.run

Steps:  1 extract -> 2 transform/clean -> 3 seats -> 4 validate -> 5 metrics -> 6 load
"""
from __future__ import annotations

import argparse
import logging
import sys
import time

from pipeline import config
from pipeline.steps import s1_extract, s2_transform, s3_seats, s4_validate, s5_metrics, s6_load

log = logging.getLogger("pipeline")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Morocco legislative elections data pipeline (Tafra files)")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s  %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S")
    t0 = time.time()

    try:
        log.info("STEP 1  extract  (%s)", config.RAW_DIR)
        extracted = s1_extract.run(config.RAW_DIR)
        log.info("STEP 2  transform / clean")
        tables, treport = s2_transform.run(extracted)
    except (FileNotFoundError, ValueError, KeyError) as exc:
        log.error("%s", exc)
        log.error("Nothing was written: the previous data/processed/ is unchanged.")
        return 1

    log.info("STEP 3  seats (estimated with config/electoral_rules.yaml)")
    results, seat_notes = s3_seats.run(tables["results"], tables["constituencies"])

    log.info("STEP 4  validate")
    results, cons, checks = s4_validate.run(results, tables["constituencies"])
    for c in checks:
        log.info("        [%-4s] %-28s violations=%d", c["status"].upper(), c["check"], c["violations"])

    log.info("STEP 5  metrics")
    out = s5_metrics.run(results, cons, tables["governments"], tables["government_parties"], tables["parties"])

    log.info("STEP 6  load")
    years = sorted(int(y) for y in results["year"].unique())
    report = {
        "transform": treport.to_dict(),
        "seats": seat_notes,
        "rules": {str(k): v for k, v in config.electoral_rules().get("elections", {}).items()},
        "checks": checks,
        "years": years,
        "rows": {"results": len(results), "constituencies": len(cons)},
    }
    files = [f["file"] for f in treport.files] + ([extracted.government_file] if extracted.government_file else [])
    s6_load.run(out, report, {"raw_dir": str(config.RAW_DIR.relative_to(config.BACKEND_DIR)), "files": files,
                              "years": years})
    log.info("done in %.1fs -> %s", time.time() - t0, config.PROCESSED_DIR)
    return 0


if __name__ == "__main__":
    sys.exit(main())
