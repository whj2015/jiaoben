import { describe, it, expect } from 'vitest';
import {
  appendTaskChunk,
  createGenerationTask,
  isTaskGenerating,
  markTaskCancelled,
  markTaskCompleted,
  markTaskFailed,
  markTaskTimedOut,
  toGenerationStatus
} from '../services/ai/task';

function createTask(now = 1000) {
  return createGenerationTask({
    scriptId: 'script-1',
    scriptName: 'Demo',
    requirement: 'do something',
    currentCode: undefined,
    contextUrl: 'https://example.com',
    now
  });
}

describe('AI generation task state machine', () => {
  it('creates a generating task with defaults', () => {
    const task = createTask(1000);

    expect(task.status).toBe('generating');
    expect(task.generatedCode).toBe('');
    expect(task.progressKey).toBe('aiGeneratingProgress');
    expect(task.startTime).toBe(1000);
    expect(task.contextUrl).toBe('https://example.com');
  });

  it('appends chunks and reports progress by line count', () => {
    const task = createTask();
    appendTaskChunk(task, 'line1\n');
    appendTaskChunk(task, 'line2');

    expect(task.generatedCode).toBe('line1\nline2');
    expect(task.progressKey).toBe('aiGeneratingProgress');
    expect(task.progressMeta).toBe(2);
  });

  it('strips markdown fences when completing', () => {
    const task = createTask();
    appendTaskChunk(task, '```javascript\n// ==UserScript==\nconst a = 1;\n```');

    markTaskCompleted(task);

    expect(task.status).toBe('completed');
    expect(task.progressKey).toBe('aiGenerateComplete');
    expect(task.generatedCode).toBe('// ==UserScript==\nconst a = 1;');
  });

  it('keeps MISSING_API_KEY as a stable error code', () => {
    const task = createTask();
    markTaskFailed(task, new Error('MISSING_API_KEY'));

    expect(task.status).toBe('error');
    expect(task.error).toBe('MISSING_API_KEY');
    expect(task.progressKey).toBe('aiGenerateFailed');
  });

  it('stores other failure messages verbatim', () => {
    const task = createTask();
    markTaskFailed(task, new Error('network down'));

    expect(task.error).toBe('network down');
  });

  it('marks cancellation with the existing wording', () => {
    const task = createTask();
    markTaskCancelled(task);

    expect(task.status).toBe('error');
    expect(task.error).toBe('USER_CANCELLED');
    expect(task.progressKey).toBe('aiGenerateCancelled');
  });

  it('detects stale generating tasks only', () => {
    const task = createTask(1000);
    expect(markTaskTimedOut(task, 500, 1400)).toBe(false);
    expect(task.status).toBe('generating');

    expect(markTaskTimedOut(task, 500, 1600)).toBe(true);
    expect(task.status).toBe('error');
    expect(task.error).toBe('AI_TIMEOUT');

    expect(markTaskTimedOut(task, 500, 5000)).toBe(false);
  });

  it('uses lastActivityAt for stale detection and refreshes it on chunks', () => {
    const task = createTask(1000);
    appendTaskChunk(task, 'chunk-1', 1400);

    expect(task.lastActivityAt).toBe(1400);
    expect(markTaskTimedOut(task, 500, 1800)).toBe(false);
    expect(markTaskTimedOut(task, 500, 1901)).toBe(true);
  });

  it('falls back to startTime for legacy tasks without lastActivityAt', () => {
    const task = createTask(1000);
    delete task.lastActivityAt;

    expect(markTaskTimedOut(task, 500, 1400)).toBe(false);
    expect(markTaskTimedOut(task, 500, 1600)).toBe(true);
  });

  it('maps tasks to the public status shape', () => {
    expect(toGenerationStatus(null)).toEqual({
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: '',
      generatedCode: ''
    });

    const task = createTask();
    appendTaskChunk(task, 'abc');

    expect(toGenerationStatus(task)).toMatchObject({
      isGenerating: true,
      scriptId: 'script-1',
      scriptName: 'Demo',
      generatedCode: 'abc'
    });
  });
});


describe('AI generation task state guards', () => {
  it('ignores chunks and transitions after cancellation', () => {
    const task = createTask();
    expect(isTaskGenerating(task)).toBe(true);
    markTaskCancelled(task);

    appendTaskChunk(task, 'late chunk');
    markTaskCompleted(task);
    markTaskFailed(task, new Error('late error'));

    expect(task.status).toBe('error');
    expect(task.error).toBe('USER_CANCELLED');
    expect(task.generatedCode).toBe('');
  });

  it('does not overwrite a completed task from stale callbacks', () => {
    const task = createTask();
    appendTaskChunk(task, 'done');
    markTaskCompleted(task);

    markTaskFailed(task, new Error('stale failure'));
    appendTaskChunk(task, 'more');

    expect(task.status).toBe('completed');
    expect(task.error).toBeUndefined();
    expect(task.generatedCode).toBe('done');
  });
});
