#!/usr/bin/env bash
# Check that a Catalyst storefront worker serves pages: HTTP 200 for requests
# with and without a Cookie header. Used by the Native Hosting workflows
# against the deployed worker and against the local `catalyst start` worker.
#
# Usage: check-storefront.sh <base-url>
#
# `/` is retried while the worker warms up. Browsers send cookies and a fresh
# curl doesn't, so the cookie requests matter: a broken cookie parser in the
# OpenNext request converter once returned a 500 for every request with a
# Cookie header while cookieless requests passed.

set -uo pipefail

base_url=${1:?Usage: check-storefront.sh <base-url>}
base_url=${base_url%/}

request() {
  curl -s -o /dev/null -L -w '%{http_code}' --max-time 30 "$@" || true
}

status=000
for attempt in 1 2 3 4 5 6; do
  status=$(request "$base_url/")
  echo "/ (attempt $attempt) -> HTTP $status"
  [ "$status" = "200" ] && break
  sleep 10
done

failed=0

if [ "$status" != "200" ]; then
  echo "::error::Expected HTTP 200 from $base_url/ but got $status"
  failed=1
fi

check_with_cookie() {
  local path=$1
  local status
  status=$(request -H 'Cookie: catalyst-ci=1' "$base_url$path")
  echo "$path (with a Cookie header) -> HTTP $status"

  if [ "$status" != "200" ]; then
    echo "::error::Expected HTTP 200 from $base_url$path with a Cookie header but got $status"
    failed=1
  fi
}

check_with_cookie /
check_with_cookie /cart

exit "$failed"
