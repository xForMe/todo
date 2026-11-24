import React from 'react';

const icons = {
  close: 'M6 6l12 12M18 6 6 18',
  refresh: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  index: 'm12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  pause: 'M9 5v14M15 5v14',
  save: 'm5 12 4 4L19 6',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 8 2 2 4-4',
};

function MemoryButton({ icon, label, tips, onClick, type = 'button', className = '', ...props }) {
  const show = event => tips.show(event.currentTarget);
  return <button {...props} type={type} className={`iconButton ${className}`}
    aria-label={label} title={label} data-tip={label} data-iconified="true"
    onMouseEnter={show} onFocus={show} onMouseLeave={tips.hide} onBlur={tips.hide}
    onClick={() => { tips.hide(); onClick?.(); }}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[icon]} /></svg>
  </button>;
}

export function ModuleMemory({ model, actions }) {
  const { path, status, indexStatus, indexHint, error, draft, loading, processing, pending, editable, canDisable, canIndex } = model;
  const tips = { show: actions.showTip, hide: actions.hideTip };
  return <>
    <header className="memoryHead">
      <div><h2 id="memoryTitle" tabIndex={-1}>模块记忆</h2><p id="memoryPath">{path}</p></div>
      <div className="memoryHeadTools">
        <MemoryButton id="memoryRefresh" icon="refresh" label="刷新" disabled={processing} onClick={actions.refresh} tips={tips} />
        <MemoryButton id="memoryClose" icon="close" label="关闭模块记忆" onClick={actions.close} tips={tips} />
      </div>
    </header>
    <div className="memoryStatusBar">
      <div className="memoryStatusGroup">
        <span className="memoryStatusLabel">记忆状态</span>
        <span id="memoryState" role="status">{loading ? '读取中…' : status || '未读取'}</span>
      </div>
      <div className="memoryStatusGroup memoryIndexGroup">
        <div>
          <span className="memoryStatusLabel">向量索引</span>
          <span id="memoryIndexState" role="status">{indexStatus || '—'}</span>
          {indexHint && <small id="memoryIndexHint">{indexHint}</small>}
        </div>
        <MemoryButton id="memoryIndex" icon="index" label="生成向量索引" disabled={!canIndex}
          aria-describedby={indexHint ? 'memoryIndexHint' : undefined} onClick={actions.index} tips={tips} />
      </div>
    </div>
    <form id="memoryForm" onSubmit={event => { event.preventDefault(); tips.hide(); actions.save(true); }} aria-describedby="memoryUsage">
      <div className="memoryFields">
        <div className="memoryField">
          <label htmlFor="memoryDescription">模块职责</label>
          <textarea id="memoryDescription" maxLength={2000} rows={3} disabled={!editable} value={draft.description}
            onChange={event => actions.change('description', event.currentTarget.value)} />
        </div>
        <div className="memoryField">
          <label htmlFor="memoryAliases">简称</label>
          <textarea id="memoryAliases" rows={2} maxLength={1620} disabled={!editable} aria-describedby="memoryAliasHint"
            value={draft.aliases} onChange={event => actions.change('aliases', event.currentTarget.value)} />
          <small id="memoryAliasHint">每行一个，最多 20 个</small>
        </div>
      </div>
      <p id="memoryUsage">仅用已确认内容辅助归属，不会自动收录事件。</p>
      <div className="memoryFeedback" hidden={(!processing || loading) && !pending && !error}>
        <div>
          <p role="status">{!loading && processing ? '正在处理…' : pending && !error ? '保存结果待核对，请查原回执。' : ''}</p>
          <p id="memoryError" role="alert">{error}</p>
        </div>
        <MemoryButton id="memoryRecover" icon="receipt" label="核对保存结果" hidden={!pending} disabled={processing}
          className="primary" onClick={actions.recover} tips={tips} />
      </div>
      <footer className="memoryFooter">
        <MemoryButton id="memoryDisable" icon="pause" label="停用模块记忆" className="danger" disabled={!canDisable}
          onClick={() => actions.save(false)} tips={tips} />
        <MemoryButton id="memorySave" icon="save" label="确认保存" className={pending ? '' : 'primary'}
          type="submit" disabled={!editable} tips={tips} />
      </footer>
    </form>
  </>;
}
