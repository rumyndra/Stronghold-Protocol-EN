"""One bundle as a UnityPy environment [CUSTOM 2026-11-28: the loader the tools/ofx scripts import was never in the
repository] — the client's bundles are LZ4AK-compressed (tools/local-extract/aklz4.py registers the decoder)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'local-extract'))
import aklz4  # noqa: E402,F401
import UnityPy  # noqa: E402


def load(path):
    return UnityPy.load(path)
