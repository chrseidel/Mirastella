// What to do about a Miro board's password prompt. No Electron here, and nothing is logged:
// the values passing through are plain passwords.
// Each answer is null or one of {type:'fill', password}, {type:'rejected'},
// {type:'offerSave', boardId, password}.
function createPromptFlow() {
  // boardId -> { saved, filled, rejected, typed }, from the first prompt until the board opens
  const attempts = new Map();

  // A saved password is filled once. A second prompt (or a wrong-password message) after that
  // means it was rejected; anything later is left to the user.
  function promptShown(boardId, savedPassword) {
    let attempt = attempts.get(boardId);
    if (!attempt) {
      attempt = { saved: savedPassword ?? null, filled: false, rejected: false, typed: null };
      attempts.set(boardId, attempt);
    }
    if (!attempt.filled) {
      if (attempt.saved === null) attempt.saved = savedPassword ?? null;
      if (attempt.saved === null) return null;
      attempt.filled = true;
      return { type: 'fill', password: attempt.saved };
    }
    if (!attempt.rejected) {
      attempt.rejected = true;
      return { type: 'rejected' };
    }
    return null;
  }

  // Only what is typed into a prompt that was seen counts.
  function typed(boardId, value) {
    const attempt = attempts.get(boardId);
    if (attempt) attempt.typed = typeof value === 'string' && value !== '' ? value : null;
    return null;
  }

  // A password from the app's own card, for the prompt that is up: it is filled, counts as typed,
  // and the next prompt is its rejection.
  function submitted(boardId, password) {
    let attempt = attempts.get(boardId);
    if (!attempt) {
      attempt = { saved: null, filled: false, rejected: false, typed: null };
      attempts.set(boardId, attempt);
    }
    attempt.filled = true;
    attempt.rejected = false;
    attempt.typed = password;
    return { type: 'fill', password };
  }

  // The board opened: the attempt is over, so a later visit fills again.
  function boardReady(boardId) {
    const attempt = attempts.get(boardId);
    attempts.delete(boardId);
    if (!attempt || attempt.typed === null || attempt.typed === attempt.saved) return null;
    return { type: 'offerSave', boardId, password: attempt.typed };
  }

  // The page now shows `boardId` (null: no board). Attempts on other boards are dropped;
  // the same board (as after unlocking) keeps its own.
  function navigated(boardId) {
    for (const other of [...attempts.keys()]) {
      if (other !== boardId) attempts.delete(other);
    }
    return null;
  }

  return { promptShown, typed, submitted, boardReady, navigated };
}

module.exports = { createPromptFlow };
