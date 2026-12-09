/* eslint-env jest */

import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import PropTypes from 'prop-types';
import {
	createRecommendationFeedback,
	getCachedRecommendationFeedbackStatus,
	hasSubmittedRecommendationFeedback,
} from '../../../firebase/recommendationFeedback';
import RecommendationFeedbackModal from './RecommendationFeedbackModal';

jest.mock('../../../firebase/recommendationFeedback', () => ({
	createRecommendationFeedback: jest.fn(),
	getCachedRecommendationFeedbackStatus: jest.fn(() => undefined),
	hasSubmittedRecommendationFeedback: jest.fn(),
}));

jest.mock('./useFeedbackDialogFocus', () => jest.fn());

const createGoal = (id, x) => ({
	id,
	x,
	y: 100,
	width: 160,
	height: 240,
	scale: 1,
	path: {
		planId: `plan-${id}`,
		goal: `Goal ${id}`,
		goalSummary: `Goal ${id}`,
		steps: [
			{ id: `${id}-step-1`, order: 1, title: 'First step', why: 'Reason one' },
			{ id: `${id}-step-2`, order: 2, title: 'Second step', why: 'Reason two' },
		],
	},
});

function findButton(label) {
	return [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === label);
}

function createDeferredPromise() {
	let resolve;
	let reject;
	const promise = new Promise((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

function SpotlightHarness({ goals, onClose, onRestoreViewport, onGoalFocus }) {
	const [focusedGoal, setFocusedGoal] = React.useState(goals[0]);
	const focusGoal = React.useCallback(
		(goal) => {
			setFocusedGoal(goal);
			onGoalFocus(goal);
		},
		[onGoalFocus],
	);
	const getGoalPaneSide = React.useCallback((goal) => (goal.id === 'left' ? 'left' : 'right'), []);
	const spotlightRect = focusedGoal?.id === 'left'
		? { left: 100, top: 100, width: 320, height: 480 }
		: { left: window.innerWidth / 2 + 100, top: 100, width: 320, height: 480 };

	return (
		<RecommendationFeedbackModal
			canvasId="canvas-1"
			currentUser={{ uid: 'user-1' }}
			goals={goals}
			legacyGoalCount={0}
			getGoalPaneSide={getGoalPaneSide}
			onGoalFocus={focusGoal}
			spotlightRect={spotlightRect}
			onRestoreViewport={onRestoreViewport}
			onClose={onClose}
		/>
	);
}

SpotlightHarness.propTypes = {
	goals: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired })).isRequired,
	onClose: PropTypes.func.isRequired,
	onRestoreViewport: PropTypes.func.isRequired,
	onGoalFocus: PropTypes.func.isRequired,
};

describe('RecommendationFeedbackModal spotlight flow', () => {
	let container;
	let root;
	let previousResizeObserver;

	beforeEach(() => {
		global.IS_REACT_ACT_ENVIRONMENT = true;
		previousResizeObserver = global.ResizeObserver;
		global.ResizeObserver = class {
			observe() {
				this.isObserving = true;
			}

			disconnect() {
				this.isObserving = false;
			}
		};
		container = document.createElement('div');
		document.body.appendChild(container);
		root = createRoot(container);
		hasSubmittedRecommendationFeedback.mockResolvedValue(false);
		getCachedRecommendationFeedbackStatus.mockReturnValue(false);
		createRecommendationFeedback.mockResolvedValue('feedback-id');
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

	it('shows the real board through a clear spotlight and advances through submit and skip', async () => {
		const goals = [createGoal('left', 100), createGoal('right', 900)];
		const originalGoals = JSON.stringify(goals);
		const onGoalFocus = jest.fn();
		const onRestoreViewport = jest.fn();
		const onClose = jest.fn();

		await act(async () => {
			root.render(
				<SpotlightHarness
					goals={goals}
					onGoalFocus={onGoalFocus}
					onRestoreViewport={onRestoreViewport}
					onClose={onClose}
				/>,
			);
			await Promise.resolve();
		});

		const dialog = container.querySelector('[role="dialog"]');
		expect(container.querySelector('[role="presentation"]').style.pointerEvents).toBe('none');
		expect(dialog.style.pointerEvents).toBe('auto');
		let dialogPane = dialog.parentElement;
		expect(container.querySelector('[aria-label="Goal reference"]')).toBeNull();
		expect(dialogPane.className).toContain('right-0');
		expect(dialogPane.className).toContain('w-1/2');
		expect(dialog.className).toContain('max-h-[90vh]');
		expect(dialog.className).toContain('max-w-2xl');
		expect(dialog.className).toContain('rounded-2xl');
		expect(dialog.className).not.toContain('h-full');
		expect(dialog.style.height).toBe('');
		expect(container.textContent).not.toContain('Checking your previous feedback…');
		expect(hasSubmittedRecommendationFeedback).not.toHaveBeenCalled();
		const formLayout = dialog.children[1];
		const questionScroller = formLayout.children[0];
		const surveyFooter = formLayout.children[1];
		expect(questionScroller.className).toContain('overflow-y-auto');
		expect(surveyFooter.className).toContain('flex-shrink-0');
		expect(questionScroller.contains(findButton('Next'))).toBe(false);
		expect(surveyFooter.contains(findButton('Skip'))).toBe(true);
		expect(surveyFooter.contains(findButton('Next'))).toBe(true);
		const blurOverlay = [...container.querySelectorAll('[aria-hidden="true"]')].find(
			(element) => element.style.backdropFilter === 'blur(4px)',
		);
		expect(blurOverlay).toBeDefined();
		expect(blurOverlay.className).toContain('bg-[#053254]/[0.18]');
		expect(blurOverlay.style.width).toBe(`${window.innerWidth}px`);
		expect(blurOverlay.style.height).toBe(`${window.innerHeight}px`);
		const leftSpotlightMask = blurOverlay.style.maskImage;
		expect(leftSpotlightMask).toContain('radial-gradient');
		expect(leftSpotlightMask).toContain('transparent');
		expect(leftSpotlightMask).toContain('rgba(0, 0, 0, 0.15)');
		expect(leftSpotlightMask).toContain('rgba(0, 0, 0, 0.55)');
		expect(leftSpotlightMask).toContain('#000 100%)');
		expect(blurOverlay.style.pointerEvents).toBe('none');
		expect(container.querySelector('[aria-hidden="true"].rounded-xl.border-2')).toBeNull();
		const getBlockerRegions = () =>
			[...container.querySelectorAll('[aria-hidden="true"]')].filter(
				(element) => element.style.pointerEvents === 'auto',
			);
		const isBlockedAt = (regions, x, y) =>
			regions.some((region) => {
				const left = parseFloat(region.style.left);
				const top = parseFloat(region.style.top);
				return (
					x >= left &&
					x <= left + parseFloat(region.style.width) &&
					y >= top &&
					y <= top + parseFloat(region.style.height)
				);
			});
		let blockerRegions = getBlockerRegions();
		expect(blockerRegions.length).toBeGreaterThan(0);
		expect(isBlockedAt(blockerRegions, 260, 340)).toBe(false);
		expect(isBlockedAt(blockerRegions, 50, 340)).toBe(false);
		expect(isBlockedAt(blockerRegions, 560, 340)).toBe(true);
		expect(onGoalFocus).toHaveBeenLastCalledWith(goals[0]);

		await act(async () => {
			findButton('Yes, I knew all of it').click();
		});

		await act(async () => {
			findButton('Next').click();
			await Promise.resolve();
			await Promise.resolve();
		});

		dialogPane = dialog.parentElement;
		expect(dialogPane.className).toContain('left-0');
		blockerRegions = getBlockerRegions();
		expect(isBlockedAt(blockerRegions, window.innerWidth / 2 + 260, 340)).toBe(false);
		expect(isBlockedAt(blockerRegions, window.innerWidth / 2 + 50, 340)).toBe(false);
		expect(isBlockedAt(blockerRegions, 480, 340)).toBe(true);
		expect(onGoalFocus).toHaveBeenLastCalledWith(goals[1]);
		expect(blurOverlay.style.maskImage).not.toBe(leftSpotlightMask);
		expect(blurOverlay.style.maskImage).toContain(`${window.innerWidth / 2 + 260}px 340px`);

		await act(async () => {
			findButton('Skip').click();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(createRecommendationFeedback).toHaveBeenLastCalledWith(
			expect.objectContaining({
				status: 'skipped',
				answers: expect.objectContaining({
					prior_knowledge: null,
					certainty_reasons: [],
					certainty_reasons_other: '',
				}),
			}),
		);
		expect(onRestoreViewport).toHaveBeenCalledTimes(1);
		expect(container.textContent).toContain('Thank you for sharing your feedback.');
		expect(dialog.parentElement.className).toContain('inset-0');
		expect(dialog.parentElement.className).not.toContain('w-1/2');
		expect(JSON.stringify(goals)).toBe(originalGoals);

		await act(async () => {
			findButton('Done').click();
		});
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('advances to the next goal before the feedback write resolves', async () => {
		const deferredWrite = createDeferredPromise();
		createRecommendationFeedback.mockReturnValueOnce(deferredWrite.promise);
		const goals = [createGoal('left', 100), createGoal('right', 900)];

		await act(async () => {
			root.render(
				<SpotlightHarness
					goals={goals}
					onGoalFocus={jest.fn()}
					onRestoreViewport={jest.fn()}
					onClose={jest.fn()}
				/>,
			);
			await Promise.resolve();
		});
		await act(async () => {
			findButton('Yes, I knew all of it').click();
		});
		await act(async () => {
			findButton('Next').click();
		});

		expect(container.textContent).toContain('Goal 2 of 2');
		expect(container.textContent).toContain('Goal right');
		expect(createRecommendationFeedback).toHaveBeenCalledTimes(1);

		await act(async () => {
			deferredWrite.resolve('feedback-id');
			await deferredWrite.promise;
		});
	});

	it('keeps a failed write retryable with the original goal payload', async () => {
		const deferredWrite = createDeferredPromise();
		createRecommendationFeedback
			.mockReturnValueOnce(deferredWrite.promise)
			.mockResolvedValueOnce('retried-feedback-id');
		const goals = [createGoal('left', 100), createGoal('right', 900)];

		await act(async () => {
			root.render(
				<SpotlightHarness
					goals={goals}
					onGoalFocus={jest.fn()}
					onRestoreViewport={jest.fn()}
					onClose={jest.fn()}
				/>,
			);
			await Promise.resolve();
		});
		await act(async () => {
			findButton('I knew some of it').click();
		});
		await act(async () => {
			findButton('Next').click();
		});
		const originalPayload = createRecommendationFeedback.mock.calls[0][0];
		expect(container.textContent).toContain('Goal 2 of 2');

		const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
		await act(async () => {
			deferredWrite.reject(new Error('offline'));
			await deferredWrite.promise.catch(() => {});
		});
		consoleError.mockRestore();
		expect(container.textContent).toContain('We could not save feedback for Goal left.');

		await act(async () => {
			findButton('Try again').click();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(createRecommendationFeedback).toHaveBeenCalledTimes(2);
		expect(createRecommendationFeedback.mock.calls[1][0]).toBe(originalPayload);
		expect(container.textContent).not.toContain('We could not save feedback for Goal left.');
	});
});
