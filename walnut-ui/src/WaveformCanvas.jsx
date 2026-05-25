import { useEffect, useRef } from 'react'

export default function WaveformCanvas({ waveform, spectrum, color = '#f0c040' }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const dpr = window.devicePixelRatio || 1
    const rect = canvas.getBoundingClientRect()
    canvas.width = rect.width * dpr
    canvas.height = rect.height * dpr
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, rect.width, rect.height)

    if (!waveform || waveform.length === 0) {
      ctx.strokeStyle = '#2a2d3a'
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(0, rect.height / 2)
      ctx.lineTo(rect.width, rect.height / 2)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#5c5f73'
      ctx.font = '12px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('暂无波形数据', rect.width / 2, rect.height / 2 - 6)
      return
    }

    const midY = rect.height / 2
    const maxAbs = Math.max(...waveform.map(Math.abs), 0.0001)
    const stepX = rect.width / waveform.length

    ctx.strokeStyle = color
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (let i = 0; i < waveform.length; i++) {
      const x = i * stepX
      const y = midY - (waveform[i] / maxAbs) * (midY - 4)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()

    if (spectrum && spectrum.length > 0) {
      const specMax = Math.max(...spectrum, 0.0001)
      const specStepX = rect.width / spectrum.length
      ctx.strokeStyle = 'rgba(240, 192, 64, 0.25)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let i = 0; i < spectrum.length; i++) {
        const x = i * specStepX
        const y = rect.height - (spectrum[i] / specMax) * (rect.height * 0.3)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  }, [waveform, spectrum, color])

  return <canvas ref={canvasRef} className="waveform-canvas" />
}
