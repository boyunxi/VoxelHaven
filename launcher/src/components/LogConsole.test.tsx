import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import LogConsole from './LogConsole';
import type { GameLogEvent, GameStateEvent } from '../tauriApi';

afterEach(cleanup);

function makeLogs(startId: number, count: number): GameLogEvent[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = startId + idx;
    return {
      id,
      timestamp: '12:00:00',
      stream: 'stdout',
      level: 'INFO',
      line: `log line ${id}`,
    };
  });
}

const idleState: GameStateEvent = {
  running: false,
  pid: null,
  loader: null,
  exitCode: null,
  message: '就绪',
};

describe('LogConsole auto-scroll', () => {
  it('keeps scrolling to bottom when the 800-line ring buffer shifts at constant length', () => {
    const { rerender } = render(
      <LogConsole
        logs={makeLogs(1, 800)}
        gameState={idleState}
        launchCommand={null}
        onClearLogs={() => {}}
      />,
    );

    const container = screen.getByTestId('log-scroll-container');
    let currentHeight = 2000;
    Object.defineProperty(container, 'scrollHeight', {
      configurable: true,
      get: () => currentHeight,
    });

    // Simulate user/viewport state after initial 800 lines, then a new line arrives (still length 800).
    container.scrollTop = 0;
    currentHeight = 2040;
    rerender(
      <LogConsole
        logs={makeLogs(2, 800)}
        gameState={idleState}
        launchCommand={null}
        onClearLogs={() => {}}
      />,
    );
    expect(container.scrollTop).toBe(2040);

    // Next shifted window also keeps length 800 and must still scroll to bottom.
    container.scrollTop = 100;
    currentHeight = 2080;
    rerender(
      <LogConsole
        logs={makeLogs(3, 800)}
        gameState={idleState}
        launchCommand={null}
        onClearLogs={() => {}}
      />,
    );
    expect(container.scrollTop).toBe(2080);
  });

  it('respects disabling auto-scroll', () => {
    const { rerender } = render(
      <LogConsole
        logs={makeLogs(1, 800)}
        gameState={idleState}
        launchCommand={null}
        onClearLogs={() => {}}
      />,
    );

    const container = screen.getByTestId('log-scroll-container');
    let currentHeight = 3000;
    Object.defineProperty(container, 'scrollHeight', {
      configurable: true,
      get: () => currentHeight,
    });

    const checkbox = screen.getByLabelText('自动滚动');
    fireEvent.click(checkbox);
    container.scrollTop = 123;
    currentHeight = 3200;

    rerender(
      <LogConsole
        logs={makeLogs(2, 800)}
        gameState={idleState}
        launchCommand={null}
        onClearLogs={() => {}}
      />,
    );
    expect(container.scrollTop).toBe(123);
  });
});
