/* eslint-env jest */

import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import GoalDeckPreview from './GoalDeckPreview';

describe('GoalDeckPreview outside-pointer handling', () => {
	let container;
	let root;
	let onExpandedChange;
	let previousResizeObserver;

	beforeEach(() => {
		global.IS_REACT_ACT_ENVIRONMENT = true;
		previousResizeObserver = global.ResizeObserver;
		global.ResizeObserver = jest.fn().mockImplementation(() => ({
			observe: jest.fn(),
			disconnect: jest.fn(),
		}));
		container = document.createElement('div');
		document.body.appendChild(container);
		root = createRoot(container);
		onExpandedChange = jest.fn();
	});

	afterEach(async () => {
		await act(async () => {
			root.unmount();
		});
		container.remove();
		if (previousResizeObserver) {
			global.ResizeObserver = previousResizeObserver;
		} else {
			delete global.ResizeObserver;
		}
		jest.clearAllMocks();
	});

	it('keeps the stack expanded for survey interactions but closes for other outside clicks', async () => {
		await act(async () => {
			root.render(
				<GoalDeckPreview
					element={{ id: 'goal-1', width: 320, height: 240, scale: 1, rotation: 0 }}
					path={{ steps: [{ id: 'step-1', order: 1, title: 'First step' }] }}
					isExpanded
					onExpandedChange={onExpandedChange}
					onUpdatePath={jest.fn()}
				>
					<div>Goal cover</div>
				</GoalDeckPreview>,
			);
		});

		const surveyControl = document.createElement('button');
		surveyControl.setAttribute('data-preserve-goal-stack-open', 'true');
		document.body.appendChild(surveyControl);
		await act(async () => {
			surveyControl.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		});
		expect(onExpandedChange).not.toHaveBeenCalled();

		const outsideTarget = document.createElement('div');
		document.body.appendChild(outsideTarget);
		await act(async () => {
			outsideTarget.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		});
		expect(onExpandedChange).toHaveBeenCalledWith(false);

		surveyControl.remove();
		outsideTarget.remove();
	});
});
