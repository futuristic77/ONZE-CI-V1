"""Unified HTML DOM query adapter preferring BeautifulSoup4 with pure-Python html.parser fallback."""

from __future__ import annotations

import html as html_lib
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Iterable

try:
    from bs4 import BeautifulSoup  # type: ignore

    HAS_BS4 = True
except ImportError:  # pragma: no cover - covered in environments without pip
    BeautifulSoup = None
    HAS_BS4 = False


VOID_ELEMENTS = {
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
}


@dataclass
class SimpleDOMNode:
    tag: str
    attrs: dict[str, str] = field(default_factory=dict)
    children: list["SimpleDOMNode | str"] = field(default_factory=list)

    @property
    def classes(self) -> set[str]:
        raw = self.attrs.get("class", "")
        return {c for c in raw.split() if c}

    def get(self, attr: str, default: str | None = None) -> str | None:
        return self.attrs.get(attr, default)

    def get_text(self, separator: str = " ", strip: bool = True) -> str:
        parts: list[str] = []

        def _walk(node: SimpleDOMNode | str) -> None:
            if isinstance(node, str):
                parts.append(node)
            else:
                if node.tag in {"script", "style"}:
                    return
                for child in node.children:
                    _walk(child)

        _walk(self)
        text = separator.join(parts)
        text = html_lib.unescape(text)
        if strip:
            text = re.sub(r"\s+", " ", text).strip()
        return text

    def find_all(
        self,
        tag: str | Iterable[str] | None = None,
        *,
        class_: str | None = None,
        attrs: dict[str, str] | None = None,
    ) -> list["SimpleDOMNode"]:
        allowed_tags: set[str] | None = None
        if isinstance(tag, str):
            allowed_tags = {tag.lower()}
        elif tag is not None:
            allowed_tags = {t.lower() for t in tag}

        results: list[SimpleDOMNode] = []

        def _walk(node: SimpleDOMNode) -> None:
            for child in node.children:
                if isinstance(child, SimpleDOMNode):
                    matches = True
                    if allowed_tags is not None and child.tag not in allowed_tags:
                        matches = False
                    if matches and class_ is not None and class_ not in child.classes:
                        matches = False
                    if matches and attrs:
                        for key, expected in attrs.items():
                            actual = child.attrs.get(key)
                            if expected is None or actual != expected:
                                matches = False
                                break
                    if matches:
                        results.append(child)
                    _walk(child)

        _walk(self)
        return results

    def find(
        self,
        tag: str | Iterable[str] | None = None,
        *,
        class_: str | None = None,
        attrs: dict[str, str] | None = None,
    ) -> "SimpleDOMNode | None":
        found = self.find_all(tag, class_=class_, attrs=attrs)
        return found[0] if found else None


class _TreeBuilder(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.root = SimpleDOMNode(tag="document")
        self.stack: list[SimpleDOMNode] = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        node = SimpleDOMNode(tag=tag_l, attrs=attr_map)
        self.stack[-1].children.append(node)
        if tag_l not in VOID_ELEMENTS:
            self.stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        node = SimpleDOMNode(tag=tag_l, attrs=attr_map)
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        for idx in range(len(self.stack) - 1, 0, -1):
            if self.stack[idx].tag == tag_l:
                del self.stack[idx:]
                break

    def _append_text(self, chunk: str) -> None:
        if not chunk:
            return
        children = self.stack[-1].children
        if children and isinstance(children[-1], str):
            children[-1] = children[-1] + chunk
        else:
            children.append(chunk)

    def handle_data(self, data: str) -> None:
        self._append_text(data)

    def handle_entityref(self, name: str) -> None:
        self._append_text(f"&{name};")

    def handle_charref(self, name: str) -> None:
        self._append_text(f"&#{name};")


@dataclass
class BS4NodeAdapter:
    """Thin wrapper normalizing BeautifulSoup Tag API to SimpleDOMNode interface."""

    tag_obj: Any

    @property
    def tag(self) -> str:
        return getattr(self.tag_obj, "name", "") or ""

    @property
    def classes(self) -> set[str]:
        val = self.tag_obj.get("class") or []
        return set(val) if isinstance(val, list) else {str(val)}

    def get(self, attr: str, default: str | None = None) -> str | None:
        val = self.tag_obj.get(attr, default)
        if isinstance(val, list):
            return " ".join(str(x) for x in val)
        return val if val is None else str(val)

    def get_text(self, separator: str = " ", strip: bool = True) -> str:
        text = self.tag_obj.get_text(separator=separator, strip=strip)
        return re.sub(r"\s+", " ", text).strip() if strip else text

    def find_all(
        self,
        tag: str | Iterable[str] | None = None,
        *,
        class_: str | None = None,
        attrs: dict[str, str] | None = None,
    ) -> list["BS4NodeAdapter"]:
        kwargs: dict[str, Any] = {}
        if class_ is not None:
            kwargs["class_"] = class_
        if attrs is not None:
            kwargs["attrs"] = attrs
        name = list(tag) if (tag is not None and not isinstance(tag, str)) else tag
        return [BS4NodeAdapter(el) for el in self.tag_obj.find_all(name, **kwargs)]

    def find(
        self,
        tag: str | Iterable[str] | None = None,
        *,
        class_: str | None = None,
        attrs: dict[str, str] | None = None,
    ) -> "BS4NodeAdapter | None":
        found = self.find_all(tag, class_=class_, attrs=attrs)
        return found[0] if found else None


def parse_html(html: str) -> SimpleDOMNode | BS4NodeAdapter:
    """Parse HTML using BeautifulSoup when installed, else pure-Python SimpleDOMNode."""
    if HAS_BS4 and BeautifulSoup is not None:
        try:
            soup = BeautifulSoup(html, "lxml")
        except Exception:
            soup = BeautifulSoup(html, "html.parser")
        return BS4NodeAdapter(soup)

    builder = _TreeBuilder()
    builder.feed(html)
    builder.close()
    return builder.root
