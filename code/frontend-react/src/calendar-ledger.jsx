import React, { useEffect, useMemo, useState } from 'react';

const STATUS_LABELS = {
  notStarted: '未开始',
  working: '进行中',
  completed: '已完成',
  cancelled: '已取消',
};
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const TAG_TITLES = { follow: '跟进', change: '改期', due: '到期' };

const isOpen = status => status === 'notStarted' || status === 'working';
const ownerOf = owner => (owner || '').trim() || '未填写';

function formatMonthTitle(ym) {
  if (!ym || ym.length < 7) return '';
  return `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月`;
}

function thingActivityOnDay(thing, day) {
  const kinds = [];
  let hasFollow = false;
  let hasChange = false;
  let hasDue = false;
  for (const ev of thing.events || []) {
    if ((ev.followups || []).some(f => f.day === day)) hasFollow = true;
    if ((ev.changes || []).some(c => c.day === day)) hasChange = true;
    if (ev.planEnd === day && isOpen(ev.status)) hasDue = true;
  }
  if ((thing.changes || []).some(c => c.day === day)) hasChange = true;
  if (thing.planEnd === day && isOpen(thing.status)) hasDue = true;
  if (hasFollow) kinds.push('follow');
  if (hasChange) kinds.push('change');
  if (hasDue) kinds.push('due');
  return kinds;
}

function rankThings(a, b) {
  const focusDiff = Number(b.focus) - Number(a.focus);
  if (focusDiff) return focusDiff;
  const delayDiff = (b.metrics?.delay_days || 0) - (a.metrics?.delay_days || 0);
  if (delayDiff) return delayDiff;
  const overdueDiff = (b.metrics?.overdue_days || 0) - (a.metrics?.overdue_days || 0);
  if (overdueDiff) return overdueDiff;
  return a.name.localeCompare(b.name, 'zh-CN');
}

export function CalendarLedger({
  data,
  month,
  loading,
  error,
  onMonthChange,
  onRefresh,
  onOpenThing,
  onLocateThing,
  onPlanChange,
  onOpenEvent,
  onFollowEvent,
  onEditEvent,
  onEnterWorkspace,
}) {
  const [selectedOwners, setSelectedOwners] = useState([]);
  const [onlyFocus, setOnlyFocus] = useState(false);
  const [onlyDelay, setOnlyDelay] = useState(false);
  const [highlightedId, setHighlightedId] = useState(null);
  const [drawer, setDrawer] = useState(null);

  const today = data?.today || '';
  const activeMonth = month || data?.month || (today ? today.slice(0, 7) : '2026-11');
  const things = useMemo(() => data?.things || [], [data]);

  const allOwners = useMemo(() => {
    const seen = new Set();
    for (const thing of things) seen.add(ownerOf(thing.owner));
    return [...seen].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [things]);

  const ownerSet = useMemo(() => new Set(selectedOwners), [selectedOwners]);

  const visibleThings = useMemo(
    () =>
      things.filter(
        thing =>
          (!ownerSet.size || ownerSet.has(ownerOf(thing.owner))) &&
          (!onlyFocus || thing.focus) &&
          (!onlyDelay || thing.metrics?.has_delay)
      ),
    [things, ownerSet, onlyFocus, onlyDelay]
  );

  const calendarCells = useMemo(() => {
    const rawDays = data?.days || [];
    return rawDays.map((entry, index) => {
      const out = !entry.in_month;
      const rows = out
        ? []
        : visibleThings
            .map(thing => ({ thing, kinds: thingActivityOnDay(thing, entry.day) }))
            .filter(item => item.kinds.length > 0)
            .sort((a, b) => rankThings(a.thing, b.thing));
      return { index, day: entry.day, out, rows };
    });
  }, [data, visibleThings]);

  const hasAnyMonthActivity = useMemo(
    () => calendarCells.some(cell => cell.rows.length > 0),
    [calendarCells]
  );

  const delayRanking = useMemo(
    () =>
      visibleThings
        .filter(thing => isOpen(thing.status) && thing.metrics?.has_delay)
        .sort(
          (a, b) =>
            (b.metrics.delay_days || 0) - (a.metrics.delay_days || 0) ||
            (b.metrics.overdue_days || 0) - (a.metrics.overdue_days || 0) ||
            a.name.localeCompare(b.name, 'zh-CN')
        ),
    [visibleThings]
  );

  const maxDelayScore = useMemo(
    () =>
      Math.max(
        1,
        ...delayRanking.map(t => (t.metrics.delay_days || 0) + (t.metrics.overdue_days || 0))
      ),
    [delayRanking]
  );

  const focusList = useMemo(
    () => visibleThings.filter(thing => thing.focus),
    [visibleThings]
  );

  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = event => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setDrawer(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  const toggleOwner = label => {
    setSelectedOwners(prev =>
      prev.includes(label) ? prev.filter(x => x !== label) : [...prev, label]
    );
  };

  const toggleHighlight = id => {
    setHighlightedId(prev => (prev === id ? null : id));
  };

  const drawerThing =
    drawer?.kind === 'thing' ? things.find(t => t.id === drawer.id) || null : null;
  const drawerDayRows =
    drawer?.kind === 'day'
      ? calendarCells.find(c => c.day === drawer.day)?.rows || []
      : [];

  return (
    <>
      <header className="clHeader">
        <h1>日历台账</h1>
        <span className="clSep" aria-hidden="true" />
        <div className="clMonth">
          <div className="clMonthGroup">
            <button
              type="button"
              aria-label="上个月"
              onClick={() => data?.prev_month && onMonthChange(data.prev_month)}
              disabled={loading || !data?.prev_month}
            >
              ‹
            </button>
            <strong id="ledgerMonthTitle">{formatMonthTitle(activeMonth)}</strong>
            <button
              type="button"
              aria-label="下个月"
              onClick={() => data?.next_month && onMonthChange(data.next_month)}
              disabled={loading || !data?.next_month}
            >
              ›
            </button>
          </div>
          <button
            type="button"
            onClick={() => onMonthChange(today ? today.slice(0, 7) : '')}
            disabled={loading}
          >
            本月
          </button>
          <button type="button" onClick={onRefresh} disabled={loading} aria-label="刷新日历台账">
            {loading ? '读取中…' : '刷新'}
          </button>
        </div>

        <div className="clLegend" aria-hidden="true">
          <span>
            <i className="clTag follow" /> 跟进
          </span>
          <span>
            <i className="clTag change" /> 改期
          </span>
          <span>
            <i className="clTag due" /> 到期
          </span>
          <span>
            <span className="clStar">★</span> 重点关注
          </span>
        </div>

        <div className="clFilters">
          <details className="clOwners">
            <summary>
              责任人：{selectedOwners.length ? selectedOwners.join('、') : '全部'}
            </summary>
            <div className="clOwnersPop">
              {allOwners.length ? (
                <>
                  {allOwners.map(label => (
                    <label key={label}>
                      <input
                        type="checkbox"
                        checked={ownerSet.has(label)}
                        onChange={() => toggleOwner(label)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  {selectedOwners.length > 0 && (
                    <div className="clOwnersFoot">
                      <button type="button" onClick={() => setSelectedOwners([])}>
                        清空筛选
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="clEmpty">暂无责任人</div>
              )}
            </div>
          </details>
          <label className={`clFilterChip${onlyFocus ? ' active' : ''}`}>
            <input
              type="checkbox"
              id="ledgerOnlyFocus"
              checked={onlyFocus}
              onChange={e => setOnlyFocus(e.currentTarget.checked)}
            />
            <span>仅看重点关注</span>
          </label>
          <label className={`clFilterChip${onlyDelay ? ' active' : ''}`}>
            <input
              type="checkbox"
              id="ledgerOnlyDelay"
              checked={onlyDelay}
              onChange={e => setOnlyDelay(e.currentTarget.checked)}
            />
            <span>仅看有延期</span>
          </label>
          <button
            type="button"
            id="ledgerEnterWorkspace"
            className="clEnterBtn"
            onClick={onEnterWorkspace}
          >
            进入工作台
          </button>
        </div>
      </header>

      {error && (
        <div className="clBanner error" role="alert">
          <span>日历台账读取失败：{error}</span>
          <button type="button" onClick={onRefresh} disabled={loading}>
            重试
          </button>
        </div>
      )}
      {!error && !data && (
        <div className="clBanner" role="status">
          <span>正在读取日历台账…</span>
        </div>
      )}

      <div className="clBody">
        <section className="clCal" aria-label="月历">
          <div className="clGrid" style={{ '--weeks': Math.max(1, Math.ceil(calendarCells.length / 7)) }}>
            {WEEKDAYS.map(w => (
              <div className="clWk" key={w}>
                {w}
              </div>
            ))}
            {calendarCells.map(cell => {
              const isToday = cell.day === today;
              const isHl =
                Boolean(highlightedId) && cell.rows.some(r => r.thing.id === highlightedId);
              const cls = [
                'clDay',
                cell.out && 'out',
                isToday && 'today',
                isHl && 'hl',
                !cell.rows.length && 'none',
              ]
                .filter(Boolean)
                .join(' ');
              const heat = Math.min(cell.rows.length, 4) / 4;
              return (
                <div
                  className={cls}
                  key={cell.day}
                  data-day={cell.day}
                  style={{ '--i': cell.index, '--heat': heat }}
                >
                  <div className="clDnum">
                    <span className="clDnumLeft">
                      {Number(cell.day.slice(8))}
                      <span className="clFullDate">{cell.day.slice(5)}</span>
                    </span>
                    {cell.rows.length > 0 && (
                      <button
                        type="button"
                        className="clDayCount"
                        title={`查看 ${cell.day} 全部 ${cell.rows.length} 项动态`}
                        onClick={() => setDrawer({ kind: 'day', day: cell.day })}
                      >
                        {cell.rows.length}项
                      </button>
                    )}
                  </div>
                  <div className="clDayRows">
                    {cell.rows.map(({ thing, kinds }) => (
                      <button
                        type="button"
                        key={thing.id}
                        className={`clRow${thing.focus ? ' focus' : ''}${
                          thing.id === highlightedId ? ' hl' : ''
                        }`}
                        onClick={() => setDrawer({ kind: 'thing', id: thing.id, day: cell.day })}
                      >
                        {thing.focus && (
                          <span className="clStar" aria-label="重点关注">
                            ★
                          </span>
                        )}
                        <span className="clNm">{thing.name}</span>
                        <span className="clOw">{ownerOf(thing.owner)}</span>
                        {kinds.map(k => (
                          <i className={`clTag ${k}`} key={k} title={TAG_TITLES[k]} />
                        ))}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {data && !hasAnyMonthActivity && (
              <div className="clMonthEmpty">
                {selectedOwners.length || onlyFocus || onlyDelay
                  ? '本月在当前筛选下没有动态'
                  : '本月暂无动态'}
              </div>
            )}
          </div>
        </section>

        <aside className="clSide">
          <section className="clPanel" aria-label="延期榜">
            <h2>延期榜</h2>
            <div className="clPanelBody">
            {delayRanking.length ? (
              delayRanking.map(thing => {
                const m = thing.metrics;
                const pct = Math.max(
                  8,
                  Math.round((((m.delay_days || 0) + m.overdue_days) / maxDelayScore) * 100)
                );
                return (
                  <button
                    type="button"
                    key={thing.id}
                    className={`clItem${highlightedId === thing.id ? ' active' : ''}`}
                    onClick={() => toggleHighlight(thing.id)}
                  >
                    <div className="clItemTop">
                      <span>
                        {thing.focus && <span className="clStar">★ </span>}
                        {thing.name}
                      </span>
                      <span className="clOw">{ownerOf(thing.owner)}</span>
                    </div>
                    <div className="clMetrics">
                      累计推迟{' '}
                      <span className={m.delay_days ? 'clBad' : undefined}>
                        {m.delay_days === null ? '无基线' : `${m.delay_days} 天`}
                      </span>{' '}
                      · 改期 {m.change_count} 次 · 超期{' '}
                      <span className={m.overdue_days ? 'clBad' : undefined}>
                        {m.overdue_days} 天
                      </span>
                    </div>
                    <div className="clBar" aria-hidden="true">
                      <i style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="clEmpty">当前筛选下没有延期事情</div>
            )}
            </div>
          </section>

          <section className="clPanel" aria-label="重点关注">
            <h2>重点关注</h2>
            <div className="clPanelBody">
            {focusList.length ? (
              focusList.map(thing => (
                <button
                  type="button"
                  key={thing.id}
                  className={`clItem${highlightedId === thing.id ? ' active' : ''}`}
                  onClick={() => toggleHighlight(thing.id)}
                >
                  <div className="clItemTop">
                    <span>
                      <span className="clStar">★ </span>
                      {thing.name}
                    </span>
                    <span className="clOw">{ownerOf(thing.owner)}</span>
                  </div>
                  <div className="clMetrics">
                    {STATUS_LABELS[thing.status] || thing.status} · 本月跟进{' '}
                    {thing.month_followup_count} 次 · 最近{' '}
                    {thing.last_followup_day ? thing.last_followup_day.slice(5) : '无'}
                    {thing.metrics?.has_delay && (
                      <>
                        {' '}
                        · <span className="clBad">有延期</span>
                      </>
                    )}
                  </div>
                </button>
              ))
            ) : (
              <div className="clEmpty">没有开启持续关注的事情</div>
            )}
            </div>
          </section>
        </aside>
      </div>

      <aside
        id="calendarLedgerDrawer"
        className={`clDrawer${drawer ? ' open' : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="clDrawerTitle"
        aria-hidden={!drawer}
      >
        {drawer?.kind === 'thing' && drawerThing && (
          <ThingDetail
            thing={drawerThing}
            day={drawer.day}
            onClose={() => setDrawer(null)}
            onOpenThing={id => onOpenThing(id)}
            onLocateThing={id => {
              setDrawer(null);
              onLocateThing(id);
            }}
            onPlanChange={id => onPlanChange(id)}
            onOpenEvent={id => onOpenEvent(id)}
            onFollowEvent={id => onFollowEvent(id)}
            onEditEvent={id => onEditEvent(id)}
          />
        )}
        {drawer?.kind === 'day' && (
          <>
            <div className="clDrawerHead">
              <h3 id="clDrawerTitle">{drawer.day} 全部动态</h3>
              <button type="button" aria-label="关闭详情" onClick={() => setDrawer(null)}>
                ✕
              </button>
            </div>
            {drawerDayRows.map(({ thing, kinds }) => (
              <button
                type="button"
                key={thing.id}
                className={`clRow${thing.focus ? ' focus' : ''}`}
                onClick={() => setDrawer({ kind: 'thing', id: thing.id, day: drawer.day })}
              >
                {thing.focus && <span className="clStar">★</span>}
                <span className="clNm">{thing.name}</span>
                <span className="clOw">{ownerOf(thing.owner)}</span>
                {kinds.map(k => (
                  <i className={`clTag ${k}`} key={k} title={TAG_TITLES[k]} />
                ))}
              </button>
            ))}
          </>
        )}
      </aside>
    </>
  );
}

function ThingDetail({
  thing,
  day,
  onClose,
  onOpenThing,
  onLocateThing,
  onPlanChange,
  onOpenEvent,
  onFollowEvent,
  onEditEvent,
}) {
  const m = thing.metrics || { delay_days: null, change_count: 0, overdue_days: 0 };
  const events = thing.events || [];
  const dayFollowups = events.flatMap(ev =>
    (ev.followups || [])
      .filter(f => f.day === day)
      .map(f => ({ ...f, eventId: ev.id, eventName: ev.name, eventOwner: ev.owner }))
  );
  const dayChanges = [
    ...(thing.changes || [])
      .filter(c => c.day === day)
      .map(c => ({ ...c, targetLabel: '事情计划' })),
    ...events.flatMap(ev =>
      (ev.changes || [])
        .filter(c => c.day === day)
        .map(c => ({ ...c, targetLabel: `${ev.name}（${ownerOf(ev.owner)}）` }))
    ),
  ];
  const dueEvents = events.filter(ev => ev.planEnd === day && isOpen(ev.status));
  const thingDueToday = thing.planEnd === day && isOpen(thing.status);

  return (
    <>
      <div className="clDrawerHead">
        <span className="clOw">{day} 当日详情</span>
        <button type="button" aria-label="关闭详情" onClick={onClose}>
          ✕
        </button>
      </div>
      <h3 id="clDrawerTitle">
        {thing.focus && <span className="clStar">★ </span>}
        {thing.name}
      </h3>
      {thing.path && <p className="clPath">{thing.path}</p>}
      <dl className="clKv">
        <dt>责任人</dt>
        <dd>{ownerOf(thing.owner)}</dd>
        <dt>状态</dt>
        <dd>{STATUS_LABELS[thing.status] || thing.status}</dd>
        <dt>计划</dt>
        <dd>
          {thing.planStart || '未设置'} → {thing.planEnd || '未设置'}
        </dd>
        <dt>基线结束</dt>
        <dd>{thing.baseline_end || '无基线'}</dd>
        <dt>持续关注</dt>
        <dd>{thing.focus ? '是' : '否'}</dd>
      </dl>

      <div className="clChips">
        <div className="clChip">
          <b className={m.delay_days ? 'clBad' : undefined}>
            {m.delay_days === null ? '—' : m.delay_days}
          </b>
          累计推迟(天)
        </div>
        <div className="clChip">
          <b>{m.change_count}</b>
          改期次数
        </div>
        <div className="clChip">
          <b className={m.overdue_days ? 'clBad' : undefined}>{m.overdue_days}</b>
          超期(天)
        </div>
      </div>

      <div className="clDrawerActions">
        <button type="button" onClick={() => onOpenThing(thing.id)}>
          编辑事情
        </button>
        <button type="button" onClick={() => onPlanChange(thing.id)}>
          延期变更
        </button>
        <button type="button" onClick={() => onLocateThing(thing.id)}>
          定位到工作空间
        </button>
      </div>

      <h4>当天跟进</h4>
      {dayFollowups.length ? (
        dayFollowups.map(f => (
          <div className="clBox" key={f.id}>
            <div className="clBoxMeta">
              <button
                type="button"
                className="clInlineLink"
                onClick={() => onOpenEvent(f.eventId)}
              >
                {f.eventName}（{ownerOf(f.eventOwner)}）
              </button>
              <span> · {f.time}</span>
            </div>
            <div>{f.content}</div>
          </div>
        ))
      ) : (
        <div className="clEmpty">当天无跟进</div>
      )}

      {dayChanges.length > 0 && (
        <>
          <h4>当天改期</h4>
          {dayChanges.map(c => (
            <div className="clBox change" key={c.id}>
              <div className="clBoxMeta">
                {c.targetLabel} · 计划结束 {c.old_end || '未设置'} → {c.new_end || '未设置'}
              </div>
              <div>{c.reason || '未填写原因'}</div>
            </div>
          ))}
        </>
      )}

      {(thingDueToday || dueEvents.length > 0) && (
        <>
          <h4>当天到期</h4>
          {thingDueToday && <div className="clBox due">事情本身计划于当天结束</div>}
          {dueEvents.map(ev => (
            <div className="clBox due" key={ev.id}>
              <button type="button" className="clInlineLink" onClick={() => onOpenEvent(ev.id)}>
                {ev.name}（{ownerOf(ev.owner)}）
              </button>
              <span> · {STATUS_LABELS[ev.status] || ev.status}</span>
            </div>
          ))}
        </>
      )}

      <h4>下属事件（{events.length}）</h4>
      {events.length ? (
        <div className="clEventList">
          {events.map(ev => {
            const em = ev.metrics || {};
            return (
              <div className="clEventCard" key={ev.id}>
                <div className="clEventHead">
                  <button
                    type="button"
                    className="clInlineLink clEventTitle"
                    onClick={() => onOpenEvent(ev.id)}
                  >
                    {ev.name}
                  </button>
                  <span className="clOw">
                    {ownerOf(ev.owner)} · {STATUS_LABELS[ev.status] || ev.status}
                  </span>
                </div>
                <div className="clEventMeta">
                  <span>
                    计划：{ev.planStart || '未设置'} → {ev.planEnd || '未设置'}
                  </span>
                  {em.overdue_days > 0 && <span className="clBad">超期 {em.overdue_days} 天</span>}
                </div>
                <div className="clEventOps">
                  <button type="button" onClick={() => onOpenEvent(ev.id)}>
                    事件详情
                  </button>
                  {isOpen(ev.status) && (
                    <button type="button" onClick={() => onFollowEvent(ev.id)}>
                      记录跟进
                    </button>
                  )}
                  <button type="button" onClick={() => onPlanChange(ev.id)}>
                    改期
                  </button>
                  <button type="button" onClick={() => onEditEvent(ev.id)}>
                    编辑
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="clEmpty">该事情下暂无事件</div>
      )}
    </>
  );
}
