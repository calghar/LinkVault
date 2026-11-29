# Sourced by setup.sh and reset.sh. Expects REPO_DIR to be set.

die() { echo "refused: $*" >&2; exit 1; }

# Absolute physical path; the path itself may not exist yet.
resolve() {
	local p=${1%/} tail=
	[ -n "$p" ] || die "empty path"
	case $p in /*) ;; *) p=$PWD/$p ;; esac
	while [ ! -e "$p" ]; do tail=/$(basename "$p")$tail; p=$(dirname "$p"); done
	case $tail in */..|*/../*) die "unresolvable '..' in $1" ;; esac
	echo "$(cd "$p" && pwd -P)$tail"
}

# Exits non-zero unless every argument resolves strictly inside <repo>/tmp.
require_inside_tmp() {
	local tmp_real p r
	tmp_real=$(resolve "$REPO_DIR/tmp") || exit 1
	[ "$tmp_real" = "$REPO_DIR/tmp" ] || die "tmp/ resolves to $tmp_real, not inside the repo"
	for p in "$@"; do
		r=$(resolve "$p") || exit 1
		case $r in "$tmp_real"/?*) ;; *) die "$p resolves to $r, outside $tmp_real" ;; esac
	done
}
