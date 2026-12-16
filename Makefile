PYTHON ?= python
.PHONY: test audit agent data quick train debug profile
test:
	$(PYTHON) -m unittest discover -s tests -v
audit:
	$(PYTHON) -m course.audit
agent:
	$(PYTHON) -m agent.scout
	$(PYTHON) -m agent.loop
data:
	$(PYTHON) -m course.data
quick:
	$(PYTHON) -m course.bench --task matrix --quick
train: data
	$(PYTHON) -m course.bench
	$(PYTHON) -m course.sensitivity
	$(PYTHON) -m course.audit --dir runs/bench
debug:
	$(PYTHON) -m pdb -m course.bench --task matrix --quick
profile:
	$(PYTHON) -m cProfile -s cumulative -m course.bench --task matrix --quick
