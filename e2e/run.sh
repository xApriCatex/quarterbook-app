#!/bin/bash
# Robot run of the real Quarterbook on a simulated iPhone (App Pipeline/PLAYBOOK-qa.md).
#   e2e/run.sh <path to the built .app> [output folder]
# Needs: Xcode, Maestro on PATH, python3 with Pillow.
set -uo pipefail
RUN_STARTED="$(date '+%Y-%m-%d %H:%M:%S')"  # the app log is read from here, however long the run takes
APP="$1"
OUT="${2:-e2e-out}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BUNDLE=app.quarterbook
# Nothing from an earlier run may be measured as if it were this one's.
rm -rf "$OUT"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
touch "$OUT/.started"
export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_DISABLE_UPDATE_CHECK=true
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000

# The newest iOS the Mac has, on a large ordinary iPhone.
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
d = json.load(sys.stdin)["devices"]
best = None
for runtime, devs in d.items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m:
        continue
    ver = (int(m.group(1)), int(m.group(2)))
    for x in devs:
        n = x["name"]
        if not n.startswith("iPhone"):
            continue
        rank = (ver, "Pro Max" in n, "Pro" in n, n)
        if best is None or rank > best[0]:
            best = (rank, x["udid"], n, runtime)
if not best:
    sys.exit("no iPhone simulator on this Mac")
print(best[1])
print(best[2], best[3], file=sys.stderr)
')
test -n "$UDID" || exit 1
echo "Simulator: $UDID"
# The robot's keyboard types exactly what it is told: spell check and autocorrect acted on made-up words typed into
# text already there (Replay, runs 16-19). Set before the phone starts (APP-CHECKLIST 43au).
xcrun simctl shutdown "$UDID" 2>/dev/null || true
# A second try after the simulator itself died starts from a wiped phone, so flow 01 again meets a first run.
if [ "${E2E_ERASE:-0}" = 1 ]; then
  xcrun simctl erase "$UDID" || exit $?
  echo "Simulator wiped for the second try"
fi
PREFS="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/Preferences/com.apple.Preferences"
for K in KeyboardAutocorrection KeyboardCheckSpelling KeyboardPrediction KeyboardShowPredictionBar KeyboardInlinePredictions; do
  defaults write "$PREFS" "$K" -bool NO
done
echo "Keyboard corrections off:"; defaults read "$PREFS" | grep -E "Keyboard" || true
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b | tail -2
xcrun simctl install "$UDID" "$APP" || exit 1
NAME="$(basename "$APP" .app)"

# The app's own database, read directly: the screen saying "Saved" is not proof that anything was stored.
db() {
  local DATA
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null)" || return 1
  find "$DATA" -name quarterbook.db -type f 2>/dev/null | head -1
}
# check_rows <what> <expected output> <sql>
check_rows() {
  local FILE GOT=""
  for _ in $(seq 1 10); do
    FILE="$(db)"
    if [ -n "$FILE" ]; then
      GOT="$(sqlite3 -readonly "$FILE" "$3" 2>&1 | tr '\n' ';')"
      if [ "$GOT" = "$2" ]; then echo "Database: $1 (ok: $GOT)"; return 0; fi
    fi
    sleep 2
  done
  echo "FAILED: the app's database $1: got '${GOT:-no database file}', needed '$2'."
  return 1
}

# Every entry by id and content, so a record silently replaced, duplicated or changed is caught, not just counted
# (APP-CHECKLIST 43aj).
ROWS_SQL="select id, flow, amount, title from entry order by id"
rows() { local FILE; FILE="$(db)" && [ -n "$FILE" ] && sqlite3 -readonly "$FILE" "$ROWS_SQL" | tr '\n' ';'; }
# A full phone, made on purpose (APP-CHECKLIST 43ah): "block on" makes the app's database refuse any new entry,
# "block off" lifts it. Written into the database itself so the real app meets the refusal on its real save.
block() {
  local FILE; FILE="$(db)"
  if [ -z "$FILE" ]; then echo "FAILED: no database to block"; return 1; fi
  if [ "$1" = on ]; then
    sqlite3 "$FILE" "create trigger robot_block before insert on entry begin select raise(fail,'the disk is full (robot test)'); end;"
  else
    sqlite3 "$FILE" "drop trigger if exists robot_block;"
  fi
}

# The checkers judge hand-made samples first, including ones that must fail (APP-CHECKLIST 43ad): a checker that
# passes everything would make every later "ok" worthless.
python3 "$HERE/test_scan_words.py" || { echo "ROBOT RUN FAILED: scan_words.py misjudged its samples"; exit 1; }
python3 "$HERE/check_same.py" --selftest || { echo "ROBOT RUN FAILED: check_same.py misjudged its samples"; exit 1; }
python3 "$HERE/scan_log.py" --selftest || { echo "ROBOT RUN FAILED: scan_log.py misjudged its samples"; exit 1; }

# The flows, in order (APP-CHECKLIST 43ag): every one must exist and run, and a flow file not in this list fails
# the run, so a deleted or added flow can never vanish or slip in silently.
FLOWS="01-first-run 02-money-in-and-out 03-export-and-pro 03b-pro-locked 04-settings-and-privacy 04b-save-refused 04c-save-again 04d-closed-mid-typing 05a-delete-cancel 05-delete-everything"
FAILED=0
ROWS2=""
ROWS3=""
for X in "$HERE"/flows/*.yaml; do
  case " $FLOWS " in *" $(basename "$X" .yaml) "*) ;; *) echo "FAILED: flow $(basename "$X") is not in the list in run.sh"; FAILED=1 ;; esac
done
for F in $FLOWS; do
  FLOW="$HERE/flows/$F.yaml"
  echo "==== $F ===="
  if [ ! -f "$FLOW" ]; then echo "FAILED: flow $F.yaml is missing"; FAILED=1; continue; fi
  case "$F" in
    04b-*) block on || FAILED=1 ;;
    04c-*) block off || FAILED=1
      check_rows "takes writes again (no robot block left)" "0;" \
        "select count(*) from sqlite_master where type='trigger' and name='robot_block'" || FAILED=1 ;;
    # APP-CHECKLIST 43ao: every field of every row of every table, kept just before the Cancels, to compare after.
    05a-*) python3 "$HERE/check_same.py" dump "$(db)" "$OUT/before-delete-cancel.json" || FAILED=1 ;;
  esac
  maestro --device "$UDID" test "$FLOW" \
    --test-output-dir="$OUT/$F" --debug-output="$OUT/$F/debug" --flatten-debug-output \
    --format=JUNIT --output="$OUT/$F.xml"
  CODE=$?
  if [ $CODE -ne 0 ]; then
    FAILED=1
    echo "FAILED: $F (exit $CODE)."
    # The simulated phone shutting itself down mid-flow is the Mac's fault, not the app's (APP-CHECKLIST 43fl):
    # exit 75 so the workflow may start once more from a wiped phone. Every other failure stays a failure.
    if ! xcrun simctl list devices | grep "$UDID" | grep -q "(Booted)" ||
       grep -rqs -e "DeviceUnreachableException" -e "Device became unreachable" -e "IOSDriverTimeoutException" "$OUT/$F"; then
      echo "SIMULATOR DIED during $F: the phone or the robot's driver on it stopped answering, so this run proves nothing either way."
      exit 75
    fi
    xcrun simctl io "$UDID" screenshot "$OUT/$F-at-failure.png" >/dev/null 2>&1 || true
    python3 "$HERE/failure_report.py" "$OUT/$F" "$UDID" || true
    # The program sits inside a bundle named after the app id (.../app.quarterbook-123.app/Quarterbook).
    PID="$(pgrep -f "\.app/$NAME\$" | head -1)"
    if [ -n "$PID" ]; then
      sample "$PID" 3 -file "$OUT/$F-where-the-app-stood.txt" 2>&1 | tail -2 || true
    else
      echo "The app was not running when the flow failed (processes with its name: $(pgrep -fl "$NAME" | head -3))."
    fi
    # 01 makes the income source and 02 the entries every later flow reads: without them nothing else can pass.
    case "$F" in
      01-*|02-*) break ;;
    esac
    continue
  fi
  # What the app really stored after each flow.
  case "$F" in
    01-*)
      check_rows "holds the one income source made on the welcome screen" "Plumbing|self;" \
        "select name, kind from business" || { FAILED=1; break; }
      check_rows "holds no entries yet" "0;" "select count(*) from entry" || { FAILED=1; break; } ;;
    02-*)
      check_rows "holds exactly the two entries the robot typed" "in|25000|Mrs Patel|se.turnover;out|1250|Screwfix|se.costOfGoods;" \
        "select flow, amount, title, category from entry order by flow" || { FAILED=1; break; }
      ROWS2="$(rows)"; echo "Entries kept for later flows: $ROWS2"
      [ -n "$ROWS2" ] || { echo "FAILED: could not read the entries back"; FAILED=1; break; } ;;
    03-*)
      check_rows "still holds the same two entries after $F" "2|23750;"         "select count(*), sum(case flow when 'in' then amount else -amount end) from entry" || FAILED=1
      # The quarter pack was made: the file the app wrote holds the income source and the two entries' totals (250.00
      # in, 12.50 out, 237.50 profit). The robot closes the share sheet without sending, so the count of packs shared
      # (which brings Apple's rating prompt) must not move: a cancelled sheet counts nothing (APP-CHECKLIST 43r).
      check_rows "counts no quarter pack shared after a cancelled sheet" "0;" "select coalesce((select value from setting where key='packsShared'), '0')" || FAILED=1
      PACK="$(find "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)" -name '*quarter-pack*.csv' -type f 2>/dev/null | head -1)"
      if [ -n "$PACK" ] && grep -q "Plumbing" "$PACK" && grep -q "250\.00" "$PACK" && grep -q "12\.50" "$PACK" && grep -q "237\.50" "$PACK"; then
        echo "Quarter pack: $(basename "$PACK") holds Plumbing and both entries' totals (ok)"; cp "$PACK" "$OUT"/
      else
        echo "FAILED: no quarter pack file holding Plumbing and the totals 250.00, 12.50, 237.50 (found: '${PACK:-none}')."; FAILED=1
      fi ;;
    04b-*)
      # Refused: the same two entries, same ids, same content, and no trace of the refused sale.
      check_rows "stored nothing when the save was refused" "$ROWS2" "$ROWS_SQL" || FAILED=1 ;;
    04c-*)
      # Saved on the second try: the two old entries untouched and the sale stored once, with its right figures.
      check_rows "kept the two old entries untouched" "$ROWS2" \
        "select id, flow, amount, title from entry where title <> 'Quillfern Bakery' order by id" || FAILED=1
      check_rows "stored the retried sale exactly once" "in|7700|Quillfern Bakery|se.turnover;" \
        "select flow, amount, title, category from entry where title = 'Quillfern Bakery'" || FAILED=1
      ROWS3="$(rows)"; echo "Entries kept for later flows: $ROWS3"
      [ -n "$ROWS3" ] || { echo "FAILED: could not read the entries back"; FAILED=1; } ;;
    04d-*)
      # Closed mid-typing: the three saved entries exactly as they were, and the half-typed words nowhere.
      check_rows "kept the three entries exactly after closing mid-typing" "$ROWS3" "$ROWS_SQL" || FAILED=1
      python3 "$HERE/scan_words.py" "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)" "Brackwold" || FAILED=1 ;;
    05a-*)
      # Delete everything cancelled at both questions: every entry and the income source still there, and nothing at
      # all changed, not one field of one row in any table (43ao: a moved or rewritten row keeps the counts).
      check_rows "kept every entry after both Cancels" "$ROWS3" "$ROWS_SQL" || FAILED=1
      python3 "$HERE/check_same.py" same "$(db)" "$OUT/before-delete-cancel.json" || FAILED=1
      check_rows "kept the income source after both Cancels" "Plumbing|self;" "select name, kind from business" || FAILED=1 ;;
    05-*)
      # Delete everything leaves nothing: no entries, no income source, back to the welcome screen, no exported files.
      check_rows "holds nothing after Delete everything" "0|0|0;"         "select (select count(*) from entry), (select count(*) from business), (select count(*) from trip)" || FAILED=1
      LEFT="$(find "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)" -name '*.csv' -type f 2>/dev/null)"
      if [ -n "$LEFT" ]; then echo "FAILED: exported files survived Delete everything: $LEFT"; FAILED=1
      else echo "Files: no exported file left after Delete everything (ok)"; fi
      # APP-CHECKLIST 43ai: the words the robot typed are nowhere in the app's whole data folder (database leftovers,
      # write-ahead log, caches, temporary files). A file that cannot be read fails rather than being skipped.
      python3 "$HERE/scan_words.py" "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)" \
        "Mrs Patel" "Screwfix" "Plumbing" "Quillfern" "Brackwold" || FAILED=1
      ;;
    *)
      # Looking at Export, Pro, Settings and Privacy changes no record.
      check_rows "still holds the same two entries after $F" "2|23750;" \
        "select count(*), sum(case flow when 'in' then amount else -amount end) from entry" || FAILED=1 ;;
  esac
done

# APP-CHECKLIST 43ai/43an: the app's own log never holds what the user typed: not whole, not half-typed, not one key
# at a time (scan_log.py, self-tested above). A log that could not be collected, or is empty, proves nothing: it fails.
if ! xcrun simctl spawn "$UDID" log show --start "$RUN_STARTED" --style compact \
  --predicate "processImagePath CONTAINS \"$NAME\"" > "$OUT/app.log" 2> "$OUT/app-log-errors.txt"; then
  echo "FAILED: collecting the app's log failed: $(head -c 300 "$OUT/app-log-errors.txt")"; FAILED=1
fi
grep -n -i -E "fatal|exception|crash" "$OUT/app.log" | tail -40 || true
if [ ! -s "$OUT/app.log" ]; then echo "FAILED: the app log could not be read"; FAILED=1
else python3 "$HERE/scan_log.py" "$OUT/app.log" "Mrs Patel" Screwfix Quillfern Brackwold || FAILED=1; fi
# Crash reports written since this run began (they can land a few seconds late).
sleep 5
CRASHES="$(find "$HOME/Library/Logs/DiagnosticReports" -type f -newer "$OUT/.started" -iname "*$NAME*" 2>/dev/null)"
if [ -n "$CRASHES" ]; then
  echo "The app CRASHED during the run:"; echo "$CRASHES"
  FAILED=1
  echo "$CRASHES" | while read -r C; do cp "$C" "$OUT"/ 2>/dev/null || true; done
fi

echo "==== screenshots ===="
python3 "$HERE/check_shots.py" "$OUT" || FAILED=1
xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
if [ $FAILED -ne 0 ]; then echo "ROBOT RUN FAILED"; exit 1; fi
echo "ROBOT RUN PASSED"
