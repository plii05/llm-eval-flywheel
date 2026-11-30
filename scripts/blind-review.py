"""Create a blind CSV or score it against the paired grading pipeline."""
import argparse
import csv
import json
import random
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("action", choices=["prepare", "score"])
parser.add_argument("report", type=Path)
parser.add_argument("ballot", type=Path)
args = parser.parse_args()
run = json.loads(args.report.read_text(encoding="utf-8"))["run"]
rows = {row["id"]: row for row in run["rows"]}
fields = ["run", "id", "question", "reference", "A", "B", "vote", "reason"]
if args.action == "prepare":
    with args.ballot.open("x", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        for row in rows.values():
            answers = [row[side]["output"] for side in ("baseline", "candidate")]
            random.SystemRandom().shuffle(answers)
            writer.writerow(dict(run=run["id"], id=row["id"], question=row["input"],
                                 reference=row["reference"], A=answers[0], B=answers[1]))
else:
    votes = []
    seen = set()
    differences = []
    with args.ballot.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if reader.fieldnames != fields:
            parser.error("Invalid ballot headers")
        for item in reader:
            key = item["id"]
            if key not in rows or key in seen or item["run"] != run["id"]:
                parser.error("Wrong run, unknown case or duplicate: " + key)
            seen.add(key)
            row = rows[key]
            baseline, candidate = row["baseline"], row["candidate"]
            if (sorted([item["A"], item["B"]]) != sorted([baseline["output"], candidate["output"]])
                    or item["question"] != row["input"] or item["reference"] != row["reference"]):
                parser.error("Case content changed: " + key)
            human = item["vote"].strip().upper()
            if not human:
                continue
            if human not in ("A", "B", "TIE"):
                parser.error("Use A, B or tie: " + key)
            # Compare the scores of the displayed first attempts only.
            a, b = (baseline, candidate) if item["A"] == baseline["output"] else (candidate, baseline)
            sa, sb = (side["attempts"][0]["score"] for side in (a, b))
            if item["A"] == item["B"] and sa != sb:
                continue  # Answer order cannot be reconstructed for identical strings.
            judge = "A" if sa > sb else "B" if sb > sa else "TIE"
            votes.append((human, judge))
            if human != judge:
                differences.append({"id": key, "human": human, "grader": judge, "reason": item["reason"]})
    n = len(votes)
    matched = sum(h == j for h, j in votes)
    expected = sum(sum(h == c for h, j in votes) * sum(j == c for h, j in votes) for c in ("A", "B", "TIE"))
    print(json.dumps(dict(run=run["id"], grader=run["judgeMode"], total=len(rows), paired=n,
                          agreement=matched/n if n else None,
                          kappa=(matched*n-expected)/(n*n-expected) if n*n != expected else None,
                          disagreements=differences), ensure_ascii=False, indent=2))
