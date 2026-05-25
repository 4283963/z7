import { useState, useCallback, useEffect } from 'react'
import WaveformCanvas from './WaveformCanvas.jsx'

const AUDIO_URL = 'http://localhost:8000'
const SERVER_URL = 'http://localhost:4000'

const VERDICT_LABELS = {
  match_high: '高度匹配 · 一对好核',
  match_medium: '中度匹配 · 尚可配对',
  match_low: '差异明显 · 不建议配对',
  no_match: '完全不匹配',
  no_signal: '未检测到信号',
  no_signal_both: '两侧均无信号',
  no_signal_one: '仅一侧有信号',
  error: '对比出错',
}

function emptyProfile() {
  return {
    has_signal: false,
    peak_frequency_hz: 0,
    tail_length_sec: 0,
    rms_db: -Infinity,
    hollow_score: 0,
    waveform: [],
    spectrum: [],
  }
}

export default function App() {
  const [walnuts, setWalnuts] = useState([])
  const [recording, setRecording] = useState(null)
  const [compareResult, setCompareResult] = useState(null)
  const [comparing, setComparing] = useState(false)
  const [findingPair, setFindingPair] = useState(false)
  const [bestPair, setBestPair] = useState(null)
  const [newName, setNewName] = useState('')
  const [pendingProfile, setPendingProfile] = useState(null)
  const [toast, setToast] = useState(null)

  const loadWalnuts = useCallback(async () => {
    try {
      const res = await fetch(`${SERVER_URL}/api/walnuts`)
      const data = await res.json()
      setWalnuts(data.walnuts || [])
    } catch (err) {
      console.error('Load walnuts failed:', err)
    }
  }, [])

  useEffect(() => {
    loadWalnuts()
  }, [loadWalnuts])

  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 2500)
  }, [])

  const record = useCallback(async () => {
    setRecording(true)
    setPendingProfile(null)
    try {
      const res = await fetch(`${AUDIO_URL}/api/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration_sec: 1.5, sample_rate: 44100 }),
      })
      const data = await res.json()
      setPendingProfile(data)
      if (!data.has_signal) {
        showToast('未检测到声音，请重新敲击核桃', 'warn')
      } else {
        showToast('录音完成，输入名称后保存', 'success')
      }
    } catch (err) {
      console.error('Record failed:', err)
      showToast('录音失败，请检查麦克风', 'error')
      setPendingProfile(emptyProfile())
    } finally {
      setRecording(false)
    }
  }, [showToast])

  const uploadFile = useCallback(async (file) => {
    if (!file) return
    setPendingProfile(null)
    const fd = new FormData()
    fd.append('file', file)
    try {
      const res = await fetch(`${AUDIO_URL}/api/analyse-file`, {
        method: 'POST',
        body: fd,
      })
      const data = await res.json()
      setPendingProfile(data)
      if (!data.has_signal) {
        showToast('文件中未检测到有效声音', 'warn')
      } else {
        showToast('文件分析完成，输入名称后保存', 'success')
      }
    } catch (err) {
      console.error('Upload failed:', err)
      showToast('上传失败', 'error')
    }
  }, [showToast])

  const saveWalnut = useCallback(async () => {
    if (!newName.trim()) {
      showToast('请输入核桃名称', 'warn')
      return
    }
    if (!pendingProfile || !pendingProfile.has_signal) {
      showToast('没有可保存的有效录音', 'warn')
      return
    }
    try {
      const res = await fetch(`${SERVER_URL}/api/walnuts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), profile: pendingProfile }),
      })
      if (res.ok) {
        showToast(`"${newName.trim()}" 已保存`, 'success')
        setNewName('')
        setPendingProfile(null)
        setBestPair(null)
        setCompareResult(null)
        loadWalnuts()
      } else {
        showToast('保存失败', 'error')
      }
    } catch (err) {
      console.error('Save failed:', err)
      showToast('保存失败', 'error')
    }
  }, [newName, pendingProfile, showToast, loadWalnuts])

  const deleteWalnut = useCallback(async (id) => {
    try {
      await fetch(`${SERVER_URL}/api/walnuts/${id}`, { method: 'DELETE' })
      setBestPair(null)
      setCompareResult(null)
      loadWalnuts()
    } catch (err) {
      console.error('Delete failed:', err)
    }
  }, [loadWalnuts])

  const findBestPair = useCallback(async () => {
    if (walnuts.length < 2) {
      showToast('至少需要 2 只核桃才能配对', 'warn')
      return
    }
    setFindingPair(true)
    setBestPair(null)
    setCompareResult(null)
    try {
      const res = await fetch(`${SERVER_URL}/api/find-best-pair`, { method: 'POST' })
      const data = await res.json()
      if (data.found && data.best_pair) {
        setBestPair(data.best_pair)
        showToast(
          `最佳配对: ${data.best_pair.walnut_a.name} ↔ ${data.best_pair.walnut_b.name} (${(data.best_pair.score * 100).toFixed(0)}%)`,
          'success'
        )
      } else {
        showToast('未找到有效配对', 'warn')
      }
    } catch (err) {
      console.error('Find best pair failed:', err)
      showToast('配对失败', 'error')
    } finally {
      setFindingPair(false)
    }
  }, [walnuts.length, showToast])

  const compareTwo = useCallback(async (walnutA, walnutB) => {
    setComparing(true)
    setCompareResult(null)
    try {
      const res = await fetch(`${SERVER_URL}/api/compare`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile_a: walnutA.profile,
          profile_b: walnutB.profile,
        }),
      })
      const data = await res.json()
      setCompareResult({
        walnut_a: walnutA,
        walnut_b: walnutB,
        ...data,
      })
    } catch (err) {
      console.error('Compare failed:', err)
      showToast('对比失败', 'error')
    } finally {
      setComparing(false)
    }
  }, [showToast])

  const isInBestPair = (id) =>
    bestPair && (bestPair.walnut_a.id === id || bestPair.walnut_b.id === id)

  const renderWalnutCard = (walnut) => {
    const profile = walnut.profile || emptyProfile()
    const hasSignal = profile.has_signal
    const gold = isInBestPair(walnut.id)

    return (
      <div
        key={walnut.id}
        className={`panel walnut-card ${gold ? 'gold-frame' : ''}`}
      >
        {gold && <div className="gold-ribbon">★ 推荐配对</div>}
        <div className="panel-header">
          <span className="panel-title">{walnut.name}</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className={`panel-badge ${hasSignal ? 'signal' : 'no-signal'}`}>
              {hasSignal ? '有信号' : '无信号'}
            </span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => deleteWalnut(walnut.id)}
              title="删除"
            >
              删除
            </button>
          </div>
        </div>

        <WaveformCanvas
          waveform={profile.waveform}
          spectrum={profile.spectrum}
          color={gold ? '#f0c040' : '#60d0f0'}
        />

        <div className="metrics">
          <div className="metric">
            <div className="metric-label">主频</div>
            <div className={`metric-value ${!hasSignal ? 'muted' : ''}`}>
              {hasSignal ? profile.peak_frequency_hz.toFixed(0) + ' Hz' : '—'}
            </div>
          </div>
          <div className="metric">
            <div className="metric-label">尾音</div>
            <div className={`metric-value ${!hasSignal ? 'muted' : ''}`}>
              {hasSignal ? profile.tail_length_sec.toFixed(3) + ' s' : '—'}
            </div>
          </div>
          <div className="metric">
            <div className="metric-label">空心度</div>
            <div className={`metric-value ${!hasSignal ? 'muted' : ''}`}>
              {hasSignal ? (profile.hollow_score * 100).toFixed(0) + '%' : '—'}
            </div>
          </div>
        </div>

        {gold && bestPair && (
          <div className="best-pair-meta">
            与 {bestPair.walnut_a.id === walnut.id
              ? bestPair.walnut_b.name
              : bestPair.walnut_a.name} 配对
            · 相似度 {(bestPair.score * 100).toFixed(0)}%
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="app">
      {toast && (
        <div className={`toast toast-${toast.type}`}>
          {toast.msg}
        </div>
      )}

      <div className="header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ textAlign: 'left' }}>
            <h1>文玩核桃 · 晃仁声波对比大屏</h1>
            <p>敲击核桃，通过频谱与尾音判断两只核桃的空心程度是否一致</p>
          </div>
          <button
            className="btn btn-gold"
            onClick={findBestPair}
            disabled={findingPair || walnuts.length < 2}
            title="一键筛选最配对核桃"
          >
            ★ 一键筛选最配对核桃
          </button>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 24 }}>
        <div className="panel-header">
          <span className="panel-title">添加新核桃</span>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn" onClick={record} disabled={recording}>
            {recording && <span className="record-indicator" />}
            {recording ? '录音中…' : '开始录音'}
          </button>
          <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
            上传文件
            <input
              type="file"
              accept="audio/*"
              style={{ display: 'none' }}
              onChange={(e) => uploadFile(e.target.files?.[0])}
            />
          </label>
          <input
            type="text"
            placeholder="输入核桃名称，如：南疆石 #1"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            style={{
              flex: 1,
              minWidth: 200,
              padding: '10px 14px',
              borderRadius: 8,
              border: '1px solid #2a2d3a',
              background: '#151823',
              color: '#e6e8eb',
              fontSize: 14,
              outline: 'none',
            }}
          />
          <button
            className="btn"
            onClick={saveWalnut}
            disabled={!pendingProfile?.has_signal || !newName.trim()}
          >
            保存到库
          </button>
          {pendingProfile && (
            <span style={{ fontSize: 12, color: '#8b8fa3' }}>
              {pendingProfile.has_signal
                ? `已录: ${pendingProfile.peak_frequency_hz.toFixed(0)}Hz / ${pendingProfile.tail_length_sec.toFixed(3)}s尾音`
                : '无信号'}
            </span>
          )}
        </div>
      </div>

      {walnuts.length === 0 ? (
        <div className="empty-state" style={{ padding: 40 }}>
          核桃库为空，请先录音或上传音频文件添加核桃
        </div>
      ) : (
        <>
          <div className="panel-header" style={{ marginBottom: 16 }}>
            <span className="panel-title" style={{ fontSize: 16 }}>
              核桃库 ({walnuts.length} 只)
            </span>
            {bestPair && (
              <span style={{ color: '#f0c040', fontSize: 13 }}>
                ★ 最佳: {bestPair.walnut_a.name} ↔ {bestPair.walnut_b.name} ({(bestPair.score * 100).toFixed(0)}%)
              </span>
            )}
          </div>

          <div
            className="grid"
            style={{
              gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))',
            }}
          >
            {walnuts.map(renderWalnutCard)}
          </div>

          {bestPair && bestPair.metrics && (
            <div className="compare-section" style={{ marginTop: 24 }}>
              <div className={`verdict ${
                bestPair.score >= 0.8 ? 'match_high' :
                bestPair.score >= 0.6 ? 'match_medium' :
                bestPair.score >= 0.4 ? 'match_low' : 'no_match'
              }`}>
                {VERDICT_LABELS[
                  bestPair.score >= 0.8 ? 'match_high' :
                  bestPair.score >= 0.6 ? 'match_medium' :
                  bestPair.score >= 0.4 ? 'match_low' : 'no_match'
                ]}
              </div>
              <div style={{ fontSize: 14, color: '#8b8fa3' }}>
                综合相似度: {(bestPair.score * 100).toFixed(1)}%
              </div>
              <div className="similarity-bar">
                <div
                  className="similarity-bar-fill"
                  style={{ width: `${bestPair.score * 100}%` }}
                />
              </div>
              <div className="compare-metrics">
                <div className="compare-metric">
                  <div className="metric-label">频谱相似度</div>
                  <div className="metric-value" style={{ fontSize: 14 }}>
                    {bestPair.metrics.spectrum_similarity != null
                      ? (bestPair.metrics.spectrum_similarity * 100).toFixed(0) + '%'
                      : '—'}
                  </div>
                </div>
                <div className="compare-metric">
                  <div className="metric-label">波形相似度</div>
                  <div className="metric-value" style={{ fontSize: 14 }}>
                    {bestPair.metrics.waveform_similarity != null
                      ? (bestPair.metrics.waveform_similarity * 100).toFixed(0) + '%'
                      : '—'}
                  </div>
                </div>
                <div className="compare-metric">
                  <div className="metric-label">主频匹配</div>
                  <div className="metric-value" style={{ fontSize: 14 }}>
                    {bestPair.metrics.frequency_match != null
                      ? (bestPair.metrics.frequency_match * 100).toFixed(0) + '%'
                      : '—'}
                  </div>
                </div>
                <div className="compare-metric">
                  <div className="metric-label">尾音匹配</div>
                  <div className="metric-value" style={{ fontSize: 14 }}>
                    {bestPair.metrics.tail_match != null
                      ? (bestPair.metrics.tail_match * 100).toFixed(0) + '%'
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
