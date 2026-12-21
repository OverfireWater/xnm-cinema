import React, { useSyncExternalStore } from "react";

const key = "xnm.v1.eporder";
function subscribe(notify) {
  window.addEventListener(key, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(key, notify);
    window.removeEventListener("storage", notify);
  };
}
const readOrder = () => localStorage.getItem(key) === "desc" ? "desc" : "asc";

// 详情页与播放器共享同一偏好，只改变展示顺序，播放、续播和历史沿用原始索引。
export function useEpisodeOrder() {
  return useSyncExternalStore(subscribe, readOrder);
}
export function episodeIndices(episodes, order) {
  return episodes.map((_, i) => order === "desc" ? episodes.length - 1 - i : i);
}
export default function EpisodeOrder({ order }) {
  return (
    <div className="ep-order" role="group" aria-label="选集顺序">
      {[["asc", "顺序"], ["desc", "倒序"]].map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={order === value}
          onClick={() => {
            localStorage.setItem(key, value);
            window.dispatchEvent(new Event(key));
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
