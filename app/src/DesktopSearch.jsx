import React, { useEffect, useId, useRef, useState } from "react";
import { SearchOutlined } from "@ant-design/icons";
import { recentSearches, rememberSearch } from "./searchHistory";
import { searchPage } from "./xnmCrypto";
import { loadShelf, TID } from "./Browse";

export default function DesktopSearch({
  initial = "",
  className = "",
  onSearch,
}) {
  const listId = useId();
  const input = useRef(null);
  const [text, setText] = useState(initial);
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [active, setActive] = useState(-1);
  const [names, setNames] = useState([]);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState([]);
  const term = text.trim();
  const recent = !term || term === initial ? history : [];
  const choices = [
    ...recent,
    ...names.filter((name) => !recent.includes(name)),
  ];
  function showOptions() {
    setHistory(recentSearches());
    setOpen(true);
  }

  useEffect(() => {
    setActive(-1);
    setNames([]);
    if (!open || composing) return;
    let current = true;
    setNotice("正在加载…");
    const timer = setTimeout(
      async () => {
        try {
          // 空输入复用首页已有片名，输入后使用与结果页相同的搜索接口。
          const result = await (term
            ? searchPage(term, 1)
            : loadShelf(TID.电影));
          if (!current) return;
          const titles = (result.data || [])
            .map((row) => row.vod_name?.trim())
            .filter(Boolean);
          setNames([...new Set(titles)].slice(0, 8));
          setNotice(titles.length ? "" : "暂无候选片名");
        } catch {
          if (current) setNotice("候选加载失败，请直接搜索");
        }
      },
      term ? 280 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, term, composing]);

  function submit(value) {
    if (!value || composing) return;
    setOpen(false);
    setText(value);
    rememberSearch(value);
    onSearch(value);
  }

  function option(name, index) {
    return (
      <div
        key={name}
        id={`${listId}-${index}`}
        role="option"
        aria-selected={active === index}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => submit(name)}
      >
        {name}
      </div>
    );
  }

  return (
    <form
      role="search"
      className={`desktop-search ${className}`}
      onClick={(e) => {
        if (!e.target.closest("button, input, .search-options")) {
          input.current.focus();
          setOpen(true);
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!term) return input.current.focus();
        submit(term);
      }}
    >
      <SearchOutlined aria-hidden="true" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="搜索片名"
        aria-autocomplete="list"
        aria-expanded={open && !composing}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="请输入关键字"
        value={text}
        onFocus={showOptions}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(e) => {
          if (composing || e.nativeEvent.isComposing || e.keyCode === 229)
            return;
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === "Enter") {
            e.preventDefault();
            submit(choices[active] || term);
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            if (!choices.length) return;
            const next =
              e.key === "ArrowDown"
                ? (active + 1) % choices.length
                : active <= 0
                  ? choices.length - 1
                  : active - 1;
            setActive(next);
            document
              .getElementById(`${listId}-${next}`)
              ?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      <button type="submit">搜索</button>
      {open && !composing && (
        <div
          className="search-options"
          id={listId}
          role="listbox"
          aria-label="候选片名"
        >
          {recent.length > 0 && (
            <div role="group" aria-label="最近搜索" className="recent-searches">
              <div className="recent-title">最近搜索</div>
              {recent.map((name, index) => option(name, index))}
            </div>
          )}
          {notice && (
            <div role="option" aria-disabled="true">
              {notice}
            </div>
          )}
          {choices
            .slice(recent.length)
            .map((name, index) => option(name, index + recent.length))}
        </div>
      )}
    </form>
  );
}
