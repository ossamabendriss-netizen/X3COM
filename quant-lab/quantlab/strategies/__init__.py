"""Bibliothèque de stratégies. Chaque module expose :

NAME, DESCRIPTION, SOURCE, FAMILY : métadonnées affichées dans la mission control
PARAM_GRID : dict {paramètre: [valeurs]} exploré pendant l'optimisation
valid(p) -> bool (optionnel) : écarte les combinaisons absurdes
signals(df, **params) -> pd.Series de positions cibles (1, 0, -1)
PINE : corps Pine v6 (string.Template, $param) qui définit `int target`

Pour ajouter une stratégie, copier `_template.py`, la renommer, puis la tester avec
`python -m quantlab run <nom>`. Les modules commençant par `_` sont ignorés.
"""
from __future__ import annotations

import importlib
import pkgutil
from types import ModuleType

REQUIRED = ("NAME", "DESCRIPTION", "SOURCE", "FAMILY", "PARAM_GRID", "signals", "PINE")


def load_all() -> dict[str, ModuleType]:
    mods = {}
    for info in pkgutil.iter_modules(__path__):
        if info.name.startswith("_"):
            continue
        mod = importlib.import_module(f"{__name__}.{info.name}")
        missing = [a for a in REQUIRED if not hasattr(mod, a)]
        if missing:
            raise AttributeError(f"Stratégie {info.name} incomplète, manque : {missing}")
        mods[mod.NAME] = mod
    return mods


def get(name: str) -> ModuleType:
    mods = load_all()
    if name not in mods:
        raise KeyError(f"Stratégie inconnue : {name}. Disponibles : {sorted(mods)}")
    return mods[name]
