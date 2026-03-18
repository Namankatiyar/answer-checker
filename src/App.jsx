import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Clock3, Library, Trash2, Upload } from 'lucide-react'
import { Button } from './components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'
import { Input } from './components/ui/input'
import { Textarea } from './components/ui/textarea'
import { Badge } from './components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './components/ui/dialog'
import { ScrollArea } from './components/ui/scroll-area'
import { cn } from './lib/utils'

const LIBRARY_STORAGE_KEY = 'answer-checker-library-v1'
const ACTIVE_KEY_STORAGE_KEY = 'answer-checker-active-key-v1'

const LETTER_TO_NUMBER = {
  A: '1',
  B: '2',
  C: '3',
  D: '4',
}

const NUMBER_TO_LETTER = {
  1: 'A',
  2: 'B',
  3: 'C',
  4: 'D',
}

const sortAnswerTokens = (tokens) =>
  [...tokens].sort((a, b) => {
    const aNum = Number(a)
    const bNum = Number(b)
    const aIsNum = Number.isFinite(aNum)
    const bIsNum = Number.isFinite(bNum)
    if (aIsNum && bIsNum) return aNum - bNum
    return a.localeCompare(b)
  })

const formatMs = (ms) => {
  const safeMs = Math.max(0, Math.floor(ms))
  const totalSeconds = Math.floor(safeMs / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${seconds}s`
}

const parseAnswerTokens = (value) => {
  if (value === null || value === undefined) return []

  const mapped = String(value)
    .split(',')
    .map((raw) => raw.trim().toUpperCase())
    .filter(Boolean)
    .map((token) => {
      if (LETTER_TO_NUMBER[token]) return LETTER_TO_NUMBER[token]
      if (/^\d+$/.test(token)) return String(Number(token))
      return null
    })
    .filter(Boolean)

  return sortAnswerTokens([...new Set(mapped)])
}

const normalizeAnswerString = (value) => parseAnswerTokens(value).join(',')

const displayAnswerWithLetters = (normalizedAnswer) => {
  if (!normalizedAnswer) return '-'
  return normalizedAnswer
    .split(',')
    .map((token) => (NUMBER_TO_LETTER[token] ? `${token}(${NUMBER_TO_LETTER[token]})` : token))
    .join(', ')
}

const buildColsForGrid = (screenWidth) => {
  if (screenWidth < 520) return 7
  if (screenWidth < 768) return 9
  if (screenWidth < 1024) return 11
  return 14
}

const loadLibrary = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LIBRARY_STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []

    return parsed.filter(
      (entry) =>
        entry &&
        typeof entry.id === 'string' &&
        typeof entry.name === 'string' &&
        typeof entry.createdAt === 'number' &&
        Array.isArray(entry.questions),
    )
  } catch {
    return []
  }
}

const getAnswerRowsFromParsedJson = (parsed) => {
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.answer_key)) return parsed.answer_key
    if (Array.isArray(parsed.answerKey)) return parsed.answerKey
  }
  return null
}

function App() {
  const [library, setLibrary] = useState(loadLibrary)
  const [activeKeyId, setActiveKeyId] = useState(() => localStorage.getItem(ACTIVE_KEY_STORAGE_KEY) ?? '')
  const [importName, setImportName] = useState('')
  const [importJsonText, setImportJsonText] = useState('')
  const [importError, setImportError] = useState('')
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [activeQuestion, setActiveQuestion] = useState(null)
  const [responses, setResponses] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [resultOpen, setResultOpen] = useState(false)
  const [activeQuestionStartedAt, setActiveQuestionStartedAt] = useState(null)
  const [perQuestionMs, setPerQuestionMs] = useState({})
  const [viewedQuestions, setViewedQuestions] = useState({})
  const [checkedQuestions, setCheckedQuestions] = useState({})
  const [gridCols, setGridCols] = useState(() => buildColsForGrid(window.innerWidth))
  const questionRefs = useRef([])
  const audioContextRef = useRef(null)

  const activeKey = useMemo(
    () => library.find((key) => key.id === activeKeyId) ?? null,
    [activeKeyId, library],
  )

  const sortedQuestions = useMemo(
    () =>
      activeKey
        ? [...activeKey.questions].sort((a, b) => a.q - b.q)
        : [],
    [activeKey],
  )

  const answerMap = useMemo(() => {
    const map = {}
    sortedQuestions.forEach((item) => {
      map[item.q] = item.ans
    })
    return map
  }, [sortedQuestions])

  const flushActiveQuestionTime = () => {
    if (!activeQuestion || !activeQuestionStartedAt) return
    const elapsed = Date.now() - activeQuestionStartedAt
    if (elapsed <= 0) return

    setPerQuestionMs((prev) => ({
      ...prev,
      [activeQuestion]: (prev[activeQuestion] ?? 0) + elapsed,
    }))
    setActiveQuestionStartedAt(Date.now())
  }

  const resetSession = () => {
    setResponses({})
    setSubmitted(false)
    setResultOpen(false)
    setActiveQuestion(null)
    setActiveQuestionStartedAt(null)
    setPerQuestionMs({})
    setViewedQuestions({})
    setCheckedQuestions({})
  }

  useEffect(() => {
    localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library))
  }, [library])

  useEffect(() => {
    if (activeKeyId) {
      localStorage.setItem(ACTIVE_KEY_STORAGE_KEY, activeKeyId)
    } else {
      localStorage.removeItem(ACTIVE_KEY_STORAGE_KEY)
    }
  }, [activeKeyId])

  useEffect(() => {
    if (!library.length) {
      setActiveKeyId('')
      return
    }

    const exists = library.some((key) => key.id === activeKeyId)
    if (!exists) {
      setActiveKeyId(library[0].id)
    }
  }, [activeKeyId, library])

  useEffect(() => {
    if (activeKey) {
      resetSession()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKeyId])

  useEffect(() => {
    const onResize = () => setGridCols(buildColsForGrid(window.innerWidth))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const answersEntered = useMemo(
    () => Object.values(responses).some((value) => parseAnswerTokens(value).length > 0),
    [responses],
  )

  const openQuestion = (q) => {
    if (activeQuestion === q) return

    flushActiveQuestionTime()
    setViewedQuestions((prev) => ({ ...prev, [q]: true }))
    setActiveQuestion(q)
    setActiveQuestionStartedAt(Date.now())
  }

  const closeQuestionPanel = () => {
    flushActiveQuestionTime()
    setActiveQuestion(null)
    setActiveQuestionStartedAt(null)
  }

  const updateResponse = (q, value) => {
    setResponses((prev) => ({ ...prev, [q]: value }))
    setCheckedQuestions((prev) => {
      const copy = { ...prev }
      delete copy[q]
      return copy
    })
    if (submitted) setSubmitted(false)
  }

  const toggleChoice = (q, num) => {
    const currentTokens = parseAnswerTokens(responses[q] ?? '')
    const answerForQ = answerMap[q] ?? ''
    const allowsMultiple = answerForQ.includes(',')
    let nextTokens

    if (allowsMultiple) {
      nextTokens = currentTokens.includes(num)
        ? currentTokens.filter((token) => token !== num)
        : [...currentTokens, num]
    } else {
      nextTokens = currentTokens[0] === num ? [] : [num]
    }

    updateResponse(q, sortAnswerTokens(nextTokens).join(','))
  }

  const parseAndSaveImport = (rawText) => {
    const parsed = JSON.parse(String(rawText ?? '').replace(/^\uFEFF/, '').trim())
    const rows = getAnswerRowsFromParsedJson(parsed)
    if (!rows) {
      throw new Error(
        'JSON must be either an array of { q, ans } or an object with "answer_key": [...].',
      )
    }

    const seen = {}
    const normalizedQuestions = rows.map((row, index) => {
      if (typeof row !== 'object' || row === null) {
        throw new Error(`Item ${index + 1} must be an object.`)
      }
      if (!Number.isInteger(row.q)) {
        throw new Error(`Item ${index + 1}: "q" must be an integer.`)
      }
      if (seen[row.q]) {
        throw new Error(`Duplicate question number found: ${row.q}.`)
      }
      seen[row.q] = true
      if (typeof row.ans !== 'string' && typeof row.ans !== 'number') {
        throw new Error(`Item ${index + 1}: "ans" must be a string or number.`)
      }
      const normalized = normalizeAnswerString(row.ans)
      if (!normalized) {
        throw new Error(
          `Item ${index + 1}: "ans" must contain comma-separated A-D and/or integer values.`,
        )
      }
      return { q: row.q, ans: normalized }
    })

    if (!normalizedQuestions.length) {
      throw new Error('Answer key cannot be empty.')
    }

    const cleanName = importName.trim()
    if (!cleanName) {
      throw new Error('Please enter a key name before importing.')
    }

    const newKey = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: cleanName,
      createdAt: Date.now(),
      questions: normalizedQuestions,
    }

    setLibrary((prev) => [newKey, ...prev])
    setActiveKeyId(newKey.id)
    setImportName('')
    setImportJsonText('')
    setImportError('')
    setLibraryOpen(false)
  }

  const onImportFromTextarea = () => {
    try {
      parseAndSaveImport(importJsonText)
    } catch (error) {
      setImportError(error.message)
    }
  }

  const onImportFile = async (event) => {
    try {
      const file = event.target.files?.[0]
      if (!file) return
      const text = await file.text()
      setImportJsonText(text)
      parseAndSaveImport(text)
    } catch (error) {
      setImportError(error.message)
    } finally {
      event.target.value = ''
    }
  }

  const onSwitchKey = (keyId) => {
    if (keyId === activeKeyId) return
    if (answersEntered) {
      const proceed = window.confirm(
        'You have entered answers in this session. Switch key and reset the current session?',
      )
      if (!proceed) return
    }
    flushActiveQuestionTime()
    setActiveKeyId(keyId)
  }

  const onDeleteKey = (keyId) => {
    if (!window.confirm('Delete this saved key from the library?')) return

    if (keyId === activeKeyId && answersEntered) {
      const proceed = window.confirm(
        'Deleting the active key will reset your current session. Continue?',
      )
      if (!proceed) return
    }

    setLibrary((prev) => prev.filter((key) => key.id !== keyId))
  }

  const getResultByQuestion = (q) => {
    const user = normalizeAnswerString(responses[q] ?? '')
    if (!user) return null
    const correct = answerMap[q]
    return {
      q,
      user,
      correct,
      isCorrect: user === correct,
    }
  }

  const attemptedResults = useMemo(
    () =>
      sortedQuestions
        .map((item) => getResultByQuestion(item.q))
        .filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [responses, sortedQuestions, answerMap],
  )

  const correctCount = attemptedResults.filter((r) => r.isCorrect).length
  const wrongCount = attemptedResults.length - correctCount
  const totalMarks = correctCount * 4 + wrongCount * -1
  const viewedCount = Object.keys(viewedQuestions).length

  const liveActiveElapsed =
    activeQuestion && activeQuestionStartedAt ? Date.now() - activeQuestionStartedAt : 0
  const totalTimeMs =
    Object.values(perQuestionMs).reduce((acc, current) => acc + current, 0) + liveActiveElapsed
  const averageTimeMs = viewedCount ? totalTimeMs / viewedCount : 0

  const onSubmit = () => {
    if (!attemptedResults.length) return
    const proceed = answersEntered
      ? window.confirm('Submit answers now? You can continue later by editing answers again.')
      : true
    if (!proceed) return

    flushActiveQuestionTime()
    setSubmitted(true)
    setResultOpen(true)
  }

  const onGridKeyDown = (event, index) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()

    let nextIndex = index
    if (event.key === 'ArrowLeft') nextIndex = Math.max(0, index - 1)
    if (event.key === 'ArrowRight') nextIndex = Math.min(sortedQuestions.length - 1, index + 1)
    if (event.key === 'ArrowUp') nextIndex = Math.max(0, index - gridCols)
    if (event.key === 'ArrowDown')
      nextIndex = Math.min(sortedQuestions.length - 1, index + gridCols)

    questionRefs.current[nextIndex]?.focus()
  }

  const getAudioContext = () => {
    if (audioContextRef.current) return audioContextRef.current
    if (typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return null
    audioContextRef.current = new AudioCtx()
    return audioContextRef.current
  }

  const playTone = (audioContext, frequency, startAt, duration, type = 'sine', gain = 0.05) => {
    const oscillator = audioContext.createOscillator()
    const gainNode = audioContext.createGain()

    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, startAt)
    gainNode.gain.setValueAtTime(0.0001, startAt)
    gainNode.gain.exponentialRampToValueAtTime(gain, startAt + 0.01)
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startAt + duration)

    oscillator.connect(gainNode)
    gainNode.connect(audioContext.destination)
    oscillator.start(startAt)
    oscillator.stop(startAt + duration)
  }

  const playCheckCue = (isCorrect) => {
    const audioContext = getAudioContext()
    if (!audioContext) return
    if (audioContext.state === 'suspended') {
      audioContext.resume()
    }

    const now = audioContext.currentTime
    if (isCorrect) {
      playTone(audioContext, 720, now, 0.1, 'triangle', 0.06)
      playTone(audioContext, 1020, now + 0.11, 0.14, 'triangle', 0.06)
      return
    }

    playTone(audioContext, 280, now, 0.14, 'sawtooth', 0.05)
    playTone(audioContext, 190, now + 0.13, 0.18, 'sawtooth', 0.05)
  }

  const checkCurrentAnswer = () => {
    if (!activeQuestion) return
    const result = getResultByQuestion(activeQuestion)
    if (!result) return
    setCheckedQuestions((prev) => ({
      ...prev,
      [activeQuestion]: result.isCorrect,
    }))
    playCheckCue(result.isCorrect)
  }

  const appendIntegerDigit = (digit) => {
    if (!activeQuestion) return
    const currentValue = /^\d*$/.test(activeIntegerValue) ? activeIntegerValue : ''
    const nextValue = currentValue === '0' ? digit : `${currentValue}${digit}`
    updateResponse(activeQuestion, nextValue)
  }

  const backspaceIntegerDigit = () => {
    if (!activeQuestion) return
    const currentValue = /^\d*$/.test(activeIntegerValue) ? activeIntegerValue : ''
    updateResponse(activeQuestion, currentValue.slice(0, -1))
  }

  const activeResponse = activeQuestion ? responses[activeQuestion] ?? '' : ''
  const activeQuestionIndex = activeQuestion
    ? sortedQuestions.findIndex((item) => item.q === activeQuestion)
    : -1
  const activeOptionTokens = parseAnswerTokens(activeResponse).filter((token) => /^[1-4]$/.test(token))
  const activeIntegerValue = activeResponse
  const activeCheckState =
    activeQuestion !== null ? checkedQuestions[activeQuestion] : undefined

  return (
    <div className="mx-auto flex h-screen max-w-6xl flex-col overflow-hidden p-3 md:p-4">
      <header className="mb-3 flex flex-col gap-3 rounded-lg border bg-card p-3 shadow-[0_0_0_1px_hsl(var(--border)),0_14px_28px_hsl(0_0%_0%_/_0.45)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Answer Checker</h1>
          <p className="text-sm text-muted-foreground">
            Active key:{' '}
            <span className="font-medium text-foreground">
              {activeKey ? activeKey.name : 'No key selected'}
            </span>
          </p>
        </div>

        <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
          <DialogTrigger asChild>
            <Button variant="outline">
              <Library className="mr-2 h-4 w-4" />
              Library
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh]">
            <DialogHeader>
              <DialogTitle>Answer Key Library</DialogTitle>
              <DialogDescription>
                Import new keys or switch between saved keys.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3">
              <Input
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                placeholder="Key name (e.g. Mock Test 1)"
              />
              <Textarea
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder='Paste JSON here, e.g. [{"q":1,"ans":"3"},{"q":2,"ans":"1,3"}]'
                className="min-h-28"
              />
              <div className="flex flex-wrap gap-2">
                <Button onClick={onImportFromTextarea}>
                  <Upload className="mr-2 h-4 w-4" />
                  Import from Text
                </Button>
                <label className="inline-flex cursor-pointer items-center rounded-md border border-input bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
                  Upload .json
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={onImportFile}
                  />
                </label>
              </div>
              {importError ? (
                <p className="text-sm font-medium text-destructive">{importError}</p>
              ) : null}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">Saved keys</h3>
              <ScrollArea className="max-h-64 rounded-md border p-2">
                {library.length ? (
                  <div className="space-y-2">
                    {library.map((key) => (
                      <div
                        key={key.id}
                        className={cn(
                          'flex items-center justify-between rounded-md border p-2',
                          key.id === activeKeyId && 'border-primary bg-primary/5',
                        )}
                      >
                        <button
                          className="flex-1 text-left"
                          onClick={() => onSwitchKey(key.id)}
                        >
                          <p className="font-medium">{key.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(key.createdAt).toLocaleString()}
                          </p>
                        </button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onDeleteKey(key.id)}
                          aria-label={`Delete ${key.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No keys saved yet.</p>
                )}
              </ScrollArea>
            </div>
          </DialogContent>
        </Dialog>
      </header>

      <main className="min-h-0 flex-1">
        {!activeKey ? (
          <Card className="h-full">
            <CardHeader>
              <CardTitle>Get started</CardTitle>
              <CardDescription>
                Open the Library and import an answer key via JSON text or file upload.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : activeQuestion === null ? (
          <Card className="flex h-full flex-col">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">Select question</CardTitle>
                  <CardDescription>
                    Pick any question to open the answer view. Arrow keys are supported.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <Clock3 className="h-4 w-4 text-muted-foreground" />
                  <span>{formatMs(totalTimeMs)}</span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
              <div
                className="grid flex-1 content-start gap-1"
                style={{
                  gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                }}
              >
                {sortedQuestions.map((question, index) => {
                  const q = question.q
                  const attempted = parseAnswerTokens(responses[q] ?? '').length > 0
                  const result = submitted ? getResultByQuestion(q) : null

                  const visualClass = result
                    ? result.isCorrect
                      ? 'bg-success text-success-foreground hover:bg-success/90'
                      : result.user
                        ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                        : 'bg-secondary text-muted-foreground hover:bg-secondary/90'
                    : attempted
                      ? 'bg-primary text-primary-foreground shadow-[0_0_12px_hsl(var(--primary)_/_0.35)] hover:bg-primary/90'
                      : 'bg-secondary text-muted-foreground hover:bg-secondary/90'

                  return (
                    <button
                      key={q}
                      ref={(element) => {
                        questionRefs.current[index] = element
                      }}
                      onClick={() => openQuestion(q)}
                      onKeyDown={(event) => onGridKeyDown(event, index)}
                      className={cn(
                        'h-8 rounded-md text-xs font-semibold ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        visualClass,
                      )}
                    >
                      {q}
                    </button>
                  )
                })}
              </div>

              <div className="flex items-center justify-between rounded-md border bg-secondary/30 px-3 py-2 text-xs md:text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">Attempted: {attemptedResults.length}</Badge>
                  <Badge variant="success">Correct: {correctCount}</Badge>
                  <Badge variant="destructive">Wrong: {wrongCount}</Badge>
                </div>
                <Button onClick={onSubmit} disabled={!attemptedResults.length}>
                  Submit
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card
            className={cn(
              'flex h-full flex-col',
              activeCheckState === true &&
                'border-success/70 shadow-[0_0_0_1px_hsl(var(--success)_/_0.55),0_0_26px_hsl(var(--success)_/_0.28)]',
              activeCheckState === false &&
                'border-destructive/70 shadow-[0_0_0_1px_hsl(var(--destructive)_/_0.55),0_0_26px_hsl(var(--destructive)_/_0.28)]',
            )}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-xl">Question {activeQuestion}</CardTitle>
                  <CardDescription>
                    Choose option boxes or enter an integer answer.
                  </CardDescription>
                </div>
                <Button variant="outline" onClick={closeQuestionPanel}>
                  Back to Grid
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col justify-between gap-2">
              <div className="space-y-2">
                <div className="grid grid-cols-4 gap-2">
                  {['1', '2', '3', '4'].map((token) => (
                    <Button
                      key={token}
                      size="lg"
                      variant={activeOptionTokens.includes(token) ? 'default' : 'outline'}
                      onClick={() => toggleChoice(activeQuestion, token)}
                      className="h-11 text-lg font-bold"
                    >
                      {NUMBER_TO_LETTER[token]}
                    </Button>
                  ))}
                </div>

                <Input
                  value={activeIntegerValue}
                  onChange={(e) => updateResponse(activeQuestion, e.target.value.replace(/\D+/g, ''))}
                  placeholder="Integer input (example: 220)"
                  inputMode="numeric"
                  className="h-9 text-sm"
                />

                <div className="rounded-md border bg-secondary/30 p-1.5">
                  <div className="mx-auto grid w-full max-w-[144px] grid-cols-3 gap-1">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <Button
                        key={digit}
                        type="button"
                        variant="outline"
                        className="aspect-square h-auto w-full p-0 text-xs font-medium"
                        onClick={() => appendIntegerDigit(digit)}
                      >
                        {digit}
                      </Button>
                    ))}
                    <div className="aspect-square" aria-hidden="true"></div>
                    <Button
                      type="button"
                      variant="outline"
                      className="aspect-square h-auto w-full p-0 text-xs font-medium"
                      onClick={() => appendIntegerDigit('0')}
                    >
                      0
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="aspect-square h-auto w-full p-0 text-xs font-medium"
                      onClick={backspaceIntegerDigit}
                    >
                      ⌫
                    </Button>
                  </div>
                </div>

                <div
                  className={cn(
                    'rounded-md border bg-secondary/30 p-2 text-xs transition-colors',
                    activeCheckState === true && 'border-success/50 bg-success/15',
                    activeCheckState === false && 'border-destructive/50 bg-destructive/15',
                  )}
                >
                  <p className="text-muted-foreground">
                    Entered: <span className="text-foreground">{activeResponse || '-'}</span>
                  </p>
                  <p
                    className={cn(
                      'mt-1 h-4 font-semibold',
                      activeCheckState === undefined && 'invisible',
                      activeCheckState === true && 'text-success',
                      activeCheckState === false && 'text-destructive',
                    )}
                  >
                    {activeCheckState === true
                      ? 'Correct answer'
                      : activeCheckState === false
                        ? 'Wrong answer'
                        : 'Status'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Button
                  size="lg"
                  variant="secondary"
                  className="h-12 text-sm"
                  disabled={activeQuestionIndex <= 0}
                  onClick={() => openQuestion(sortedQuestions[activeQuestionIndex - 1].q)}
                >
                  Previous
                </Button>
                <Button
                  size="lg"
                  className="h-12 text-sm"
                  onClick={checkCurrentAnswer}
                  disabled={!parseAnswerTokens(activeResponse).length}
                >
                  Check Answer
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  className="h-12 text-sm"
                  disabled={activeQuestionIndex >= sortedQuestions.length - 1}
                  onClick={() => openQuestion(sortedQuestions[activeQuestionIndex + 1].q)}
                >
                  Next
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>

      <Dialog open={resultOpen} onOpenChange={setResultOpen}>
        <DialogContent className="max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>Results</DialogTitle>
            <DialogDescription>
              Attempted questions only. Unanswered questions are excluded.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-2">
            <div className="flex items-center justify-between">
              <span>Correct</span>
              <Badge variant="success">{correctCount}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Wrong</span>
              <Badge variant="destructive">{wrongCount}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Attempted</span>
              <Badge variant="secondary">{attemptedResults.length}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Total marks</span>
              <Badge>{totalMarks}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Total time taken</span>
              <Badge variant="outline">{formatMs(totalTimeMs)}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Average time / viewed</span>
              <Badge variant="outline">{formatMs(averageTimeMs)}</Badge>
            </div>
          </div>

          <ScrollArea className="max-h-72 rounded-md border p-2">
            <div className="space-y-2">
              {attemptedResults.map((result) => (
                <div
                  key={result.q}
                  className={cn(
                    'rounded-md border p-2 text-sm',
                    result.isCorrect
                      ? 'border-success/40 bg-success/10'
                      : 'border-destructive/40 bg-destructive/10',
                  )}
                >
                  <div className="mb-1 flex items-center gap-2 font-medium">
                    <span>Q{result.q}</span>
                    {result.isCorrect ? (
                      <span className="inline-flex items-center gap-1 text-success">
                        <Check className="h-4 w-4" /> Correct
                      </span>
                    ) : (
                      <span className="text-destructive">Wrong</span>
                    )}
                  </div>
                  <p>User: {displayAnswerWithLetters(result.user)}</p>
                  <p>Correct: {displayAnswerWithLetters(result.correct)}</p>
                </div>
              ))}
            </div>
          </ScrollArea>

          <DialogFooter>
            <Button variant="secondary" onClick={() => setResultOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default App
