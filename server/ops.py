"""The op vocabulary, validated server-side so a bad model line never reaches the board."""
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError


class _Op(BaseModel):
    model_config = ConfigDict(populate_by_name=True)


class New(_Op):
    op: Literal["new"]; id: str; kind: Literal["list", "array", "stack", "tree", "graph", "queue", "hash", "grid",
                                        "heap", "vars", "intervals", "chart"]
    title: Optional[str] = None; directed: Optional[bool] = None
    buckets: Optional[int] = None; rows: Optional[int] = None; cols: Optional[int] = None
    rowLabels: Optional[list[str]] = None; colLabels: Optional[list[str]] = None
    doubly: Optional[bool] = None; min: Optional[float] = None; max: Optional[float] = None
class Add(_Op):
    op: Literal["add"]; id: str; label: str; at: Optional[int] = None
    parent: Optional[str] = None; side: Optional[Literal["left", "right"]] = None; bucket: Optional[int] = None
    name: Optional[str] = None; via: Optional[str] = None; end: Optional[bool] = None
    from_: Optional[float] = Field(default=None, alias="from"); to: Optional[float] = None
    in_: str = Field(alias="in")
class Fill(_Op):
    op: Literal["fill"]; r: int; c: int; label: str
    in_: str = Field(alias="in")
class Dequeue(_Op):
    op: Literal["dequeue"]
    in_: str = Field(alias="in")
class Code(_Op):
    op: Literal["code"]; id: str; lines: list[str]; title: Optional[str] = None
class Line(_Op):
    op: Literal["line"]; n: Optional[int] = None
    in_: str = Field(alias="in")
class Remove(_Op):
    op: Literal["remove"]; id: str; list: Optional[str] = None
    in_: Optional[str] = Field(default=None, alias="in")
class Set(_Op):
    op: Literal["set"]; id: str; label: str; end: Optional[bool] = None
class Swap(_Op):
    op: Literal["swap"]; a: str; b: str
    in_: Optional[str] = Field(default=None, alias="in")
class Reverse(_Op):
    op: Literal["reverse"]; list: Optional[str] = None
    in_: Optional[str] = Field(default=None, alias="in")
class Pointer(_Op):
    op: Literal["pointer"]; id: str; target: Optional[str] = None; name: Optional[str] = None
class Link(_Op):
    op: Literal["link", "connect"]; id: str; to: str
    from_: str = Field(alias="from")
class Edge(_Op):
    op: Literal["edge"]; id: str; to: str; w: Optional[str] = None; mark: Optional[bool] = None
    in_: str = Field(alias="in")
    from_: str = Field(alias="from")
class Visit(_Op):
    op: Literal["visit"]; id: str; on: Optional[bool] = None
class Label(_Op):
    op: Literal["label"]; id: str; target: str; text: str
class Highlight(_Op):
    op: Literal["highlight"]; id: str; target: str
class Write(_Op):
    op: Literal["write"]; id: str; text: str; at: Optional[Literal["title", "note"]] = None
class Erase(_Op):
    op: Literal["erase"]; id: str
class Clear(_Op):
    op: Literal["clear"]
class Sort(_Op):  # the browser runs this sorting algorithm on the array, step by step, with its own narration
    op: Literal["sort"]; algo: str; code: Optional[bool] = None; quiet: Optional[bool] = None
    in_: str = Field(alias="in")
class Ask(_Op):  # the tutor asked the student a question: the player stops here and waits for the answer
    op: Literal["ask"]; expect: str = ""
class ClearInk(_Op):  # wipe the student's blue sketch (after the tutor has redrawn it properly)
    op: Literal["clear_ink"]
# legacy list-only ops (scripted lesson, older prompts)
class ListNew(_Op):
    op: Literal["list_new"]; list: str; head: Optional[bool] = None
class Insert(_Op):
    op: Literal["insert"]; list: str; id: str; label: str; index: Optional[int] = None


Op = Annotated[
    Union[New, Add, Fill, Dequeue, Code, Line, Remove, Set, Swap, Reverse, Pointer, Link, Edge, Visit, Label, Highlight, Write, Erase, Clear, ClearInk, Ask, Sort, ListNew, Insert],
    Field(discriminator="op"),
]
_op = TypeAdapter(Op)


def clean_beat(raw) -> list | None:
    """Keep strings and valid ops; drop anything malformed. None if nothing usable."""
    if not isinstance(raw, list):
        return None
    out: list = []
    for part in raw:
        if isinstance(part, str):
            out.append(part)
            continue
        try:
            if isinstance(part, dict):
                for k in ("rowLabels", "colLabels"):
                    if isinstance(part.get(k), list):
                        part = {**part, k: [str(x) for x in part[k]]}
                for k in ("label", "w"):  # numbers are fine, the board shows text
                    if isinstance(part.get(k), (int, float)) and not isinstance(part.get(k), bool):
                        part = {**part, k: str(part[k])}
            dumped = _op.validate_python(part).model_dump(by_alias=True, exclude_none=True)
            if dumped["op"] == "pointer" and "target" not in dumped:
                dumped["target"] = None  # explicit null = remove the marker
            if dumped["op"] == "line" and "n" not in dumped:
                dumped["n"] = None  # clear the cursor
            if dumped["op"] == "new":
                for k in ("rowLabels", "colLabels"):
                    if k in dumped:
                        dumped[k] = [str(x)[:6] for x in dumped[k][:10]]
            if dumped["op"] == "code":
                dumped["lines"] = [l[:48] for l in dumped["lines"][:12]]
            out.append(dumped)
        except ValidationError as e:
            print(f"[tutor] dropped op {part}: {e.errors()[0]['msg']}", flush=True)
    return out if any(isinstance(p, str) and p.strip() for p in out) else None
