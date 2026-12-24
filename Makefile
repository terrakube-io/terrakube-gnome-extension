.PHONY: build test smoke
build:
	bash scripts/build.sh
test:
	bash scripts/check.sh
smoke: build
	bash tests/shell.sh
