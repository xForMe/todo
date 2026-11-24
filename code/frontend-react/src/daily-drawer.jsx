import React from 'react';

function FollowRecord({ record, onImages }) {
  return <article className="dailyEntry">
    <time dateTime={record.created_at}>{record.created_at.slice(11, 16)}</time>
    <p>{record.content}</p>
    {record.new_end !== record.old_end && <small>截止时间 {record.old_end} → {record.new_end} · 已加入延期记录</small>}
    {record.note && <small>{record.note}</small>}
    {!!record.image_ids?.length && (onImages ? <button type="button" data-follow-images={record.id}
      onClick={() => onImages(record.id)}>图片 {record.image_ids.length} 张</button>
      : <small>附图 {record.image_ids.length} 张</small>)}
  </article>;
}

function FollowRecords({ view, onImages }) {
  return <>
    <h3 id="dailyRecordsTitle">{view ? `当日记录 ${view.records.length} · ${view.day}` : '当日记录'}</h3>
    <div id="dailyRecords">{view && (view.records.length ? view.records.map(record =>
      <FollowRecord key={record.id} record={record} onImages={onImages} />
    ) : <p className="muted">{view.legacy_at ? '旧梳理标记，无跟进正文' : '今天还没有跟进记录'}</p>)}</div>
  </>;
}

export function FollowHistoryButton({ id, name, onOpen }) {
  return <button type="button" className="followHistoryEntry iconButton" title="查看跟进历史" aria-haspopup="dialog"
    aria-label={`查看跟进历史：${name}`} onClick={() => onOpen(id)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1" /></svg>
  </button>;
}

export function FollowHistory({ name, view, error, actions }) {
  const groups = new Map();
  for (const record of view?.records ?? []) {
    if (!groups.has(record.day)) groups.set(record.day, []);
    groups.get(record.day).push(record);
  }
  const markers = new Map((view?.legacy_markers ?? []).map(mark => [mark.day, mark]));
  const days = [...groups.keys(), ...markers.keys()].sort().reverse();
  return <>
    <div className="drawerHead"><h2 id="followHistoryTitle">跟进历史</h2>
      <button type="button" id="followHistoryClose" className="iconButton" title="关闭跟进历史"
        aria-label="关闭跟进历史" onClick={actions.close}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
    <div className="dailyBody">
      <strong>{view?.event_name ?? name}</strong>
      <p className="muted">记录时间为北京时间，最新记录在前。</p>
      {error ? <div><p role="alert" className="error">读取失败：{error}</p>
        <button type="button" onClick={actions.reload}>重新读取</button></div>
        : !view ? <p role="status">正在读取跟进历史…</p>
        : !days.length ? <p role="status">暂无跟进记录</p>
        : days.map(day => <section key={day} className="followHistoryDay">
          <h3><time dateTime={day}>{day}</time></h3>
          {markers.has(day) ? <p className="muted">{markers.get(day).reviewed_at.slice(11, 16)} · 旧梳理标记，无跟进正文</p>
            : groups.get(day).map(record => <FollowRecord key={record.id} record={record} />)}
        </section>)}
    </div>
  </>;
}

export function DailyDrawer({ model, actions }) {
  const { content, busy, canWrite, view, path, result, reload, plain, verify, retry } = model;
  return <>
    <div className="dailyHead"><h2 id="dailyFollowTitle">当日跟进</h2><div className="dailyHeadActions">
      <button type="button" id="dailySave" className="primary" title="保存跟进" aria-label="保存跟进"
        disabled={busy || !canWrite} onClick={actions.save}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h9" /></svg>
      </button>
      <button type="button" id="dailyClose" title="关闭当日跟进" aria-label="关闭当日跟进"
        disabled={busy} onClick={actions.close}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div></div>
    <div className="dailyBody">
      <div id="dailyContext">{view && <><strong>{view.item.name}</strong><p>{path}</p>
        <p>当前截止：{view.item.planEnd || '未排期'}</p></>}</div>
      <label htmlFor="dailyContent">本次跟进</label>
      <textarea id="dailyContent" maxLength={4000} rows={3} placeholder="记录这次跟进情况…"
        disabled={busy || !canWrite} value={content} onChange={event => actions.input(event.currentTarget.value)} />
      <div id="dailyImageSlot" style={{ display: 'contents' }} />
      <small>明确说明当前任务已完成，保存后标记为已完成；明确延期时同步截止日期及延期记录。</small>
      <p id="dailyResult" role="status" className={result?.error ? 'error' : undefined} hidden={!result}>{result?.text}</p>
      <div className="dailyRecovery">
        <button type="button" id="dailyReload" hidden={!reload} disabled={busy} onClick={actions.reload}>重新读取</button>
        <button type="button" id="dailyPlain" hidden={!plain} disabled={busy || !canWrite} onClick={actions.plain}>仅保存跟进</button>
        <button type="button" id="dailyVerify" hidden={!verify} onClick={actions.verify}>核对保存结果</button>
        <button type="button" id="dailyRetry" hidden={!retry} onClick={actions.retry}>使用原操作标识重试</button>
      </div>
      <FollowRecords view={view} onImages={actions.images} />
    </div>
  </>;
}
