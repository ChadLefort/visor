#!/bin/bash

# Shell wrapper for visor. Outside Herdr and tmux, `visor wt create` can't change this shell's directory,
# so it leaves the new worktree's path in a file the wrapper makes for that one run, then cds into
# it. When the shell defines visor_prerun, as a wrapper for a visor of your own can, it runs first in
# this shell with the same arguments, so it can load what that visor's commands need.
# Source this file in your .zshrc / .bashrc:
#   source "$HOME/development/visor/apps/cli/bin/visor-wrapper.sh"

visor() {
	local target code dir

	if typeset -f visor_prerun >/dev/null 2>&1; then
		visor_prerun "$@"
	fi

	target="$(mktemp "${TMPDIR:-/tmp}/visor-cd.XXXXXX")" || {
		command visor "$@"
		return
	}
	VISOR_CD_FILE="$target" command visor "$@"
	code=$?
	dir="$(cat "$target")"
	rm -f "$target"

	if [ "$code" -eq 0 ] && [ -n "$dir" ] && [ -d "$dir" ]; then
		builtin cd "$dir" || return
	fi

	return "$code"
}
