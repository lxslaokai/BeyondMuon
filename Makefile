PYTHON ?= python
.PHONY: test demo portable
test:
	$(PYTHON) -m unittest discover -s tests -v
demo:
	$(PYTHON) -X utf8 -c "from agent import research; print(research.replay()['summary'])"
portable:
	$(PYTHON) -X utf8 scripts/portable.py
