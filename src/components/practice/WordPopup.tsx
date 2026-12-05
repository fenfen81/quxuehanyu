import { useEffect, useRef, useCallback, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import type { Lang } from '@/i18n/translations'
import { t } from '@/i18n/translations'

interface WordPopupProps {
  word: string | null
  pinyin: string
  meaning: string
  open: boolean
  onOpenChange: (open: boolean) => void
  lang?: Lang
}

export function WordPopup({ word, pinyin, meaning, open, onOpenChange, lang = 'zh' }: WordPopupProps) {
  const tt = (k: Parameters<typeof t>[0]) => t(k, lang)
  const containerRef = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const writersRef = useRef<any[]>([])
  // 播放代次：切换词 / 关闭弹窗 / 重置时递增，用于中断旧的逐字播放链
  const playTokenRef = useRef(0)
  // 串行播放的定时器，切换/关闭时清除
  const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 每个字对应的动画时长（毫秒），create 后按笔画数估算填入
  const durationsRef = useRef<number[]>([])
  const [statusMsg, setStatusMsg] = useState('')

  const stopPlayback = useCallback(() => {
    playTokenRef.current++
    if (playTimerRef.current !== null) {
      clearTimeout(playTimerRef.current)
      playTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    // 词变化或弹窗关闭：中断任何正在进行的逐字播放链
    stopPlayback()
    if (!open || !word) return

    setStatusMsg(`⏳ ${tt('popup_loading')}`)

    writersRef.current.forEach((w) => { try { w.destroy() } catch {} })
    writersRef.current = []
    if (containerRef.current) containerRef.current.innerHTML = ''

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const HW = (window as any).HanziWriter
    if (!HW) {
      setStatusMsg(`❌ ${tt('popup_not_loaded')}`)
      if (containerRef.current) {
        containerRef.current.innerHTML =
          `<div style="color:red;padding:20px;text-align:center">${tt('popup_not_loaded')}<br><small>${tt('popup_refresh')}</small></div>`
      }
      return
    }

    const charArr = word.split('').filter(c => /[\u4e00-\u9fff]/.test(c))
    if (charArr.length === 0) {
      setStatusMsg(`⚠️ ${tt('popup_no_hanzi')}`)
      return
    }

    const cellSize = Math.min(140, Math.floor((window.innerWidth - 80) / Math.max(charArr.length, 1)))
    const hwSize = Math.max(80, Math.min(cellSize, 140))

    let attempts = 0
    const maxAttempts = 20

    const initWriters = () => {
      attempts++

      if (!containerRef.current) {
        if (attempts < maxAttempts) {
          requestAnimationFrame(initWriters)
        } else {
          setStatusMsg(`❌ ${tt('popup_not_loaded')}`)
        }
        return
      }

      containerRef.current.innerHTML = ''
      let successCount = 0
      durationsRef.current = []

      charArr.forEach((c, idx) => {
        const div = document.createElement('div')
        div.style.display = 'inline-block'
        div.style.textAlign = 'center'
        div.style.verticalAlign = 'top'
        div.style.margin = '0 8px'

        const nameDiv = document.createElement('div')
        nameDiv.style.fontWeight = 'bold'
        nameDiv.style.fontSize = '20px'
        nameDiv.textContent = c
        div.appendChild(nameDiv)

        const sbId = 'hw-' + c + '-' + idx + '-' + Date.now()
        const strokeBox = document.createElement('div')
        strokeBox.id = sbId
        strokeBox.style.width = hwSize + 'px'
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(strokeBox as any).style.height = hwSize + 'px'
        strokeBox.style.border = '1px solid #ddd'
        strokeBox.style.margin = '4px auto'
        strokeBox.style.borderRadius = '4px'
        strokeBox.style.backgroundColor = '#fff'
        div.appendChild(strokeBox)

        containerRef.current!.appendChild(div)

        try {
          // 用 charDataLoader 自行加载字形数据，顺便记录笔画数用于串行播放定时
          const w = HW.create(sbId, c, {
            width: hwSize,
            height: hwSize,
            padding: 8,
            strokeColor: '#2255bb',
            outlineColor: '#ddd',
            showOutline: true,
            // 加快笔顺节奏：默认 delayBetweenStrokes=1000ms 太慢，学生看两个同时写更吃力
            strokeAnimationSpeed: 1.5,
            delayBetweenStrokes: 220,
            charDataLoader: (char: string, onComplete: (d: unknown) => void) => {
              fetch(`/hanzi-data/${encodeURIComponent(char)}.json`)
                .then(r => r.json())
                .then((data: { strokes?: string[] }) => {
                  // 笔画数 → 动画时长：每笔约 400/1.5≈267ms + 220ms 间隔 ≈ 487ms，加 500ms 余量
                  const strokes = data.strokes?.length ?? 10
                  durationsRef.current[idx] = strokes * 490 + 600
                  onComplete(data)
                })
                .catch(() => {
                  durationsRef.current[idx] = 5000
                  onComplete({ strokes: [], medians: [] })
                })
            },
          })
          if (w) {
            writersRef.current.push(w)
            successCount++
          } else {
            console.warn('HanziWriter.create returned null for', c)
          }
        } catch (err) {
          console.error('HanziWriter create error for "' + c + '":', err)

          const errDiv = document.createElement('div')
          errDiv.style.color = 'red'
          errDiv.style.fontSize = '12px'
          errDiv.style.padding = '40px 10px'
          errDiv.textContent = `${tt('popup_load_failed')} ` + c
          strokeBox.appendChild(errDiv)
        }
      })

      if (successCount === charArr.length) {
        setStatusMsg('')
      } else if (successCount > 0) {
        setStatusMsg(`⚠️ ${tt('popup_partial')} (${successCount}/${charArr.length})`)
      } else {
        setStatusMsg(`❌ ${tt('popup_all_failed')}`)
      }
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(initWriters)
    })

    return () => {
      stopPlayback()
      writersRef.current.forEach((w) => { try { w.destroy() } catch {} })
      writersRef.current = []
      setStatusMsg('')
    }
  }, [open, word, lang, stopPlayback])

  // 逐字串行播放：前一个字写完再写后一个字，避免两个字同时书写学生看不过来。
  // 关键：HanziWriter 3.7 的 animateCharacter() 返回的 Promise / onComplete 在本项目
  // 环境下不会 resolve/回调（已实测），故不能依赖它们串联，否则动画卡住变白板。
  // 改用按笔画数估算的定时器推进：写完第 i 个字、等待其时长后再启动第 i+1 个字。
  const playAll = useCallback(() => {
    stopPlayback()  // 先中断上一次播放（并递增 token）
    const token = playTokenRef.current
    const writers = [...writersRef.current]
    let i = 0
    const playNext = () => {
      if (playTokenRef.current !== token) return  // 已被关闭/切词/重置中断
      if (i >= writers.length) return
      const w = writers[i]
      const duration = durationsRef.current[i] ?? 4500
      i++
      try {
        // animateCharacter 本身即从空白逐笔书写，无需预先隐藏
        w.animateCharacter()
      } catch {
        // 单字播放失败则跳过
      }
      // 等待该字动画时长后播放下一个（不用 Promise/onComplete）
      playTimerRef.current = setTimeout(playNext, duration)
    }
    playNext()
  }, [stopPlayback])

  const resetAll = useCallback(() => {
    stopPlayback()  // 中断当前播放链并清除定时器
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    writersRef.current.forEach((w: any) => {
      try { w.hideCharacter(); w.showOutline() } catch {}
    })
  }, [stopPlayback])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[92vw] max-w-lg sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-2xl flex items-center gap-2">
            {word}
            {statusMsg && <span className="text-sm font-normal text-muted-foreground">{statusMsg}</span>}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-4 text-base">
            <span><strong>{tt('popup_pinyin')}：</strong>{pinyin || '—'}</span>
            <span><strong>{tt('popup_meaning')}：</strong>{meaning || '—'}</span>
          </div>
          <div
            ref={containerRef}
            className="flex flex-wrap justify-center py-2 min-h-[150px] border rounded-lg bg-gray-50"
            style={{ minHeight: '150px' }}
          />
          <div className="flex justify-center gap-3">
            <Button variant="outline" size="sm" onClick={playAll}>
              ▶ {tt('popup_play_stroke')}
            </Button>
            <Button variant="outline" size="sm" onClick={resetAll}>
              ↺ {tt('reset')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
