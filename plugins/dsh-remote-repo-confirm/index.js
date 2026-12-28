/**
 * Host half of Remote repository write confirmation.
 *
 * The guard exists to stop "rushing ahead" with remote writes, not to make the
 * user approve every single command. In one session:
 *   1. If the human explicitly said to push / operate on the remote repository
 *      (only a direct human message counts), the matching operation is allowed.
 *      Merely asking to inspect or fix a bug in a remote repository does NOT
 *      count as permission to push.
 *   2. Otherwise the guard stops the call and asks once, in plain language,
 *      what it wants to do and why it needs to touch the remote repository.
 *   3. After the human approves that question, later remote-write calls in the
 *      same session are allowed without asking again.
 *
 * We deliberately do NOT use tools/pre-execute's `ask` decision: that path is
 * routed through ctx.approval and is auto-rejected when the session uses the
 * Full access preset (approval policy "never"). Instead we await the same
 * human userQuestions answerer that DSH's own CUA approvals use, and treat
 * only an exact one-shot approve click as consent. No permission preset,
 * cached grant, or model-controlled value can grant it.
 *
 * Session confirmations live only in this Host process's memory: a Host
 * restart asks once again for the resumed session (fail closed).
 */
import {
  APPROVE_LABEL,
  buildConfirmationQuestion,
  inspectToolCall,
  isApprovalAnswer,
} from './lib/guard.js'
import {
  coversFindings,
  explicitGrantsFromSession,
} from './lib/authorization.js'

export const name = 'remote-repo-confirm'

function denied(reason) {
  return {
    kind: 'deny',
    reason,
    info: { name: 'RemoteRepoConfirmationRequired', code: 'REMOTE_REPO_CONFIRM_REQUIRED' },
  }
}

function errorCode(error) {
  return error && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

/** Install the gate for every agent in this profile, including future sessions. */
export function apply(ctx) {
  // One pending click per agent; two simultaneous flagged calls must not
  // collapse into one question or let the second reuse the first's answer.
  const asking = new WeakSet()
  // Sessions in which the human already approved one confirmation prompt.
  // Keyed by the durable SessionId; never shared between different sessions.
  const confirmedSessions = new Set()

  ctx.on('tools/pre-execute', async (exec, next) => {
    const session = exec.agent?.session
    const cwd = session?.header?.cwd ?? process.cwd()
    let findings
    try {
      findings = inspectToolCall(exec.name, exec.arguments, cwd)
    } catch (error) {
      // We only throw here on an unexpected classifier failure. Fail closed
      // for the two tools that can actually execute arbitrary code; other
      // tools are outside this guard's scope.
      if (exec.name === 'pwsh' || exec.name === 'bash' || exec.name === 'cua_run_code') {
        return denied(`远程仓库写操作检查失败，本次调用未执行：${errorText(error)}`)
      }
      return next()
    }
    if (findings.length === 0) return next()

    // The human's direct words in this session may already authorise exactly
    // what is about to happen. "Fix the bug in the remote repo" does not match
    // any write action, so it stays gated. The guard-off finding is never
    // covered by an instruction about remote repositories.
    const touchesGuard = findings.some(f => f.category === 'guardOff')
    const sessionId = session?.id == null ? '' : String(session.id)
    if (!touchesGuard) {
      const grants = explicitGrantsFromSession(session)
      if (coversFindings(grants, findings)) return next()
      // One approval in this session allows later remote writes in this same
      // session. A new session (or a restarted Host) has its own memory.
      if (sessionId && confirmedSessions.has(sessionId)) return next()
    }

    // Preserve the decisions of the normal permission pipeline first: if
    // something downstream already denies, cancels, or asks under an active
    // approval policy, do not duplicate that prompt with ours.
    const downstream = await next()
    if (downstream.kind !== 'allow') return downstream
    if (exec.signal?.aborted) return { kind: 'cancel' }
    if (!exec.agent) {
      return denied('远程仓库写操作需要在主会话中由你手动点击确认，本次调用没有可确认的会话，因此未执行。')
    }
    if (exec.agent.session?.header?.origin === 'subagent') {
      return denied('远程仓库写操作只能在主会话中由你手动点击确认；子智能体不能发起该确认，因此本次调用未执行。请把需要的操作交回主会话处理。')
    }

    const questions = ctx.get('userQuestions')
    if (!questions || typeof questions.ask !== 'function') {
      return denied('人工确认界面当前不可用，无法取得你的手动点击确认，远程仓库写操作未执行。')
    }
    if (asking.has(exec.agent)) {
      return denied('已有一条远程仓库写操作正在等待你手动点击确认；本次调用未执行，请先处理上一条确认。')
    }

    asking.add(exec.agent)
    try {
      const question = buildConfirmationQuestion(findings)
      const answer = await questions.ask({
        agent: exec.agent,
        signal: exec.signal,
        // No wait/timeout: this must stay a blocking, one-question approval
        // surface like DSH's own CUA approvals, never a continued share-answerable question.
        questions: [question],
      })
      if (exec.signal?.aborted) return { kind: 'cancel' }
      if (!isApprovalAnswer(answer)) {
        return denied(`你没有点击「${APPROVE_LABEL}」，远程仓库写操作未执行。不要绕过确认；请等待用户明确同意后重新发起。`)
      }
      // Only an actual click on the approve option records the session grant.
      // Disabling the guard itself is never remembered as remote-write consent.
      if (sessionId && !touchesGuard) confirmedSessions.add(sessionId)
      return { kind: 'allow' }
    } catch (error) {
      if (exec.signal?.aborted) return { kind: 'cancel' }
      const code = errorCode(error)
      if (code === 'ASK_ABORTED' || code === 'ASK_CANCELLED') {
        return denied('人工确认已取消，远程仓库写操作未执行。')
      }
      return denied(`未取得手动点击确认（${code || '确认界面不可用'}），远程仓库写操作未执行。${errorText(error)}`)
    } finally {
      asking.delete(exec.agent)
    }
  }, { prepend: true })
}
