import React, { useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
	createRecommendationFeedback,
	getCachedRecommendationFeedbackStatus,
	hasSubmittedRecommendationFeedback,
} from '../../../firebase/recommendationFeedback';
import {
	RECOMMENDATION_FEEDBACK_QUESTIONS,
	RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION,
	RECOMMENDATION_FEEDBACK_TITLE,
} from './recommendationFeedbackQuestions';
import useFeedbackDialogFocus from './useFeedbackDialogFocus';

const MAX_OTHER_ANSWER_LENGTH = 500;
const SPOTLIGHT_CONTEXT_PADDING = 64;
const SPOTLIGHT_FADE_DISTANCE = 260;
const hasOwn = (record, key) => Object.prototype.hasOwnProperty.call(record, key);

function getSpotlightContextPadding(goalElement, spotlightRect) {
	if (!spotlightRect || !goalElement) return SPOTLIGHT_CONTEXT_PADDING;

	const goalWidth = (Number(goalElement.width) || 320) * Math.max(Number(goalElement.scale) || 1, 0.1);
	const viewportZoom = spotlightRect.width / goalWidth;
	return Math.max(SPOTLIGHT_CONTEXT_PADDING, Math.ceil(60 * viewportZoom));
}

function getSpotlightBlurMask(spotlightRect, contextPadding) {
	if (!spotlightRect) return undefined;

	const innerRadiusX = spotlightRect.width / 2 + contextPadding;
	const innerRadiusY = spotlightRect.height / 2 + contextPadding;
	const outerRadiusX = innerRadiusX + SPOTLIGHT_FADE_DISTANCE;
	const outerRadiusY = innerRadiusY + SPOTLIGHT_FADE_DISTANCE;
	const clearStop = Math.min(innerRadiusX / outerRadiusX, innerRadiusY / outerRadiusY) * 100;
	const lightFadeStop = clearStop + (100 - clearStop) * 0.45;
	const mediumFadeStop = clearStop + (100 - clearStop) * 0.8;
	const centerX = spotlightRect.left + spotlightRect.width / 2;
	const centerY = spotlightRect.top + spotlightRect.height / 2;

	return `radial-gradient(ellipse ${outerRadiusX}px ${outerRadiusY}px at ${centerX}px ${centerY}px, transparent 0%, transparent ${clearStop.toFixed(
		1,
	)}%, rgba(0, 0, 0, 0.15) ${lightFadeStop.toFixed(1)}%, rgba(0, 0, 0, 0.55) ${mediumFadeStop.toFixed(
		1,
	)}%, #000 100%)`;
}

function getInteractionBlockerRegions(spotlightRect, viewportWidth, viewportHeight, contextPadding) {
	if (!spotlightRect) {
		return [{ left: 0, top: 0, width: viewportWidth, height: viewportHeight }];
	}

	const holeLeft = Math.max(0, Math.min(viewportWidth, spotlightRect.left - contextPadding));
	const holeRight = Math.max(
		0,
		Math.min(viewportWidth, spotlightRect.left + spotlightRect.width + contextPadding),
	);
	const holeTop = Math.max(0, Math.min(viewportHeight, spotlightRect.top - contextPadding));
	const holeBottom = Math.max(
		0,
		Math.min(viewportHeight, spotlightRect.top + spotlightRect.height + contextPadding),
	);

	return [
		{ left: 0, top: 0, width: viewportWidth, height: holeTop },
		{ left: 0, top: holeBottom, width: viewportWidth, height: viewportHeight - holeBottom },
		{ left: 0, top: holeTop, width: holeLeft, height: holeBottom - holeTop },
		{ left: holeRight, top: holeTop, width: viewportWidth - holeRight, height: holeBottom - holeTop },
	].filter((region) => region.width > 0 && region.height > 0);
}

const createEmptyAnswers = () => {
	const emptyAnswers = Object.fromEntries(
		RECOMMENDATION_FEEDBACK_QUESTIONS.map((question) => [
			question.id,
			question.type === 'multiple_choice' ? [] : null,
		]),
	);
	RECOMMENDATION_FEEDBACK_QUESTIONS.forEach((question) => {
		if (question.options?.some((option) => option.freeText)) {
			emptyAnswers[`${question.id}_other`] = '';
		}
	});
	return emptyAnswers;
};

const isOptionSelected = (question, option, answers) =>
	question.type === 'multiple_choice'
		? Array.isArray(answers[question.id]) && answers[question.id].includes(option.code)
		: answers[question.id] === option.code;

const getPlanSteps = (path) =>
	[...(path?.steps ?? [])]
		.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
		.map((step) => {
			const planStep = {
				title: step.title || '',
				why: step.why || '',
				resources: (step.resources ?? []).map((resource) => ({
					name: resource.name || '',
					phone: resource.phone || '',
					url: resource.url || '',
				})),
			};
			const substeps = (step.subpath?.steps ?? []).map((substep) => ({
				title: substep.title || '',
				detail: substep.detail || '',
			}));
			if (substeps.length > 0) planStep.substeps = substeps;
			return planStep;
		});

const RecommendationFeedbackModal = ({
	open,
	canvasId,
	currentUser,
	goals,
	legacyGoalCount,
	getGoalPaneSide,
	onGoalFocus,
	spotlightRect,
	onRestoreViewport,
	onClose,
}) => {
	const initialPlanId = goals[0]?.path?.planId;
	const initialFeedbackStatus = getCachedRecommendationFeedbackStatus(currentUser?.uid, initialPlanId);
	const [currentGoalIndex, setCurrentGoalIndex] = useState(0);
	const [isThankYou, setIsThankYou] = useState(false);
	const [lookupState, setLookupState] = useState(initialFeedbackStatus === undefined ? 'loading' : 'ready');
	const [lookupPlanId, setLookupPlanId] = useState(initialFeedbackStatus === undefined ? null : initialPlanId);
	const [lookupError, setLookupError] = useState('');
	const [feedbackStatusByPlanId, setFeedbackStatusByPlanId] = useState(() =>
		initialFeedbackStatus === undefined ? {} : { [initialPlanId]: initialFeedbackStatus },
	);
	const [answers, setAnswers] = useState(createEmptyAnswers);
	const [saveError, setSaveError] = useState('');
	const [failedFeedbackWrites, setFailedFeedbackWrites] = useState([]);
	const [retryingFeedbackWriteKeys, setRetryingFeedbackWriteKeys] = useState(() => new Set());
	const dialogRef = useRef(null);
	const lookupRequestRef = useRef(0);
	const mountedRef = useRef(true);
	const activeFeedbackWriteElementIdsRef = useRef(new Set());
	const goalElement = goals[currentGoalIndex] ?? null;
	const path = goalElement?.path;
	const planId = path?.planId;
	const cachedFeedbackStatus = getCachedRecommendationFeedbackStatus(currentUser?.uid, planId);
	const hasLocalFeedbackStatus = Boolean(planId && hasOwn(feedbackStatusByPlanId, planId));
	const hasCurrentFeedbackStatus = hasLocalFeedbackStatus || cachedFeedbackStatus !== undefined;
	const currentHasSubmitted = hasLocalFeedbackStatus
		? feedbackStatusByPlanId[planId]
		: cachedFeedbackStatus === true;
	let currentLookupState = 'loading';
	if (hasCurrentFeedbackStatus) currentLookupState = 'ready';
	else if (lookupPlanId === planId) currentLookupState = lookupState;
	const goal = path?.goal || path?.goalSummary || 'this goal';
	const [feedbackTitleBeforeGoal, feedbackTitleAfterGoal] = RECOMMENDATION_FEEDBACK_TITLE.split('{goal}');
	const planSteps = useMemo(() => getPlanSteps(path), [path]);
	const boardSide = goalElement ? getGoalPaneSide(goalElement) : null;
	const viewportWidth = typeof window === 'undefined' ? 0 : window.innerWidth;
	const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight;
	const spotlightContextPadding = getSpotlightContextPadding(goalElement, spotlightRect);
	const spotlightBlurMask = getSpotlightBlurMask(spotlightRect, spotlightContextPadding);
	const interactionBlockerRegions = getInteractionBlockerRegions(
		spotlightRect,
		viewportWidth,
		viewportHeight,
		spotlightContextPadding,
	);

	useEffect(() => {
		if (open && goalElement && !isThankYou) onGoalFocus(goalElement);
	}, [goalElement, isThankYou, onGoalFocus, open]);

	useEffect(() => {
		if (open && isThankYou) onRestoreViewport();
	}, [isThankYou, onRestoreViewport, open]);

	useEffect(() => {
		if (!open && isThankYou) {
			setCurrentGoalIndex(0);
			setIsThankYou(false);
			setAnswers(createEmptyAnswers());
			setSaveError('');
		}
	}, [isThankYou, open]);

	const advanceAfterSave = () => {
		if (currentGoalIndex < goals.length - 1) {
			setCurrentGoalIndex((index) => index + 1);
			return;
		}
		setIsThankYou(true);
	};

	const persistFeedbackWrite = async (write) => {
		const { key, payload, previousStatus, wasStatusKnown } = write;
		try {
			await createRecommendationFeedback(payload);
			if (mountedRef.current) {
				if (payload.status === 'submitted') {
					setFeedbackStatusByPlanId((previous) => ({
						...previous,
						[payload.planId]: true,
					}));
				}
				setFailedFeedbackWrites((previous) => previous.filter((item) => item.key !== key));
			}
		} catch (error) {
			// eslint-disable-next-line no-console
			console.error('Failed to save recommendation feedback:', error);
			if (mountedRef.current) {
				if (payload.status === 'submitted') {
					setFeedbackStatusByPlanId((previous) => {
						const next = { ...previous };
						if (wasStatusKnown) next[payload.planId] = previousStatus;
						else delete next[payload.planId];
						return next;
					});
				}
				setFailedFeedbackWrites((previous) => {
					if (previous.some((item) => item.key === key)) return previous;
					return [...previous, write];
				});
			}
		} finally {
			activeFeedbackWriteElementIdsRef.current.delete(key);
			if (mountedRef.current) {
				setRetryingFeedbackWriteKeys((previous) => {
					if (!previous.has(key)) return previous;
					const next = new Set(previous);
					next.delete(key);
					return next;
				});
			}
		}
	};

	const checkPreviousFeedback = React.useCallback(async () => {
		const requestId = lookupRequestRef.current + 1;
		lookupRequestRef.current = requestId;
		const requestedPlanId = planId;
		if (!currentUser?.uid || !planId) {
			setLookupPlanId(planId ?? null);
			setLookupState('ready');
			return;
		}

		setLookupPlanId(requestedPlanId);
		setLookupState('loading');
		setLookupError('');
		try {
			const submitted = await hasSubmittedRecommendationFeedback(currentUser.uid, planId);
			if (!mountedRef.current || requestId !== lookupRequestRef.current || requestedPlanId !== planId) return;
			setFeedbackStatusByPlanId((previous) => ({
				...previous,
				[requestedPlanId]: submitted,
			}));
			setLookupState('ready');
		} catch (error) {
			if (!mountedRef.current || requestId !== lookupRequestRef.current || requestedPlanId !== planId) return;
			// eslint-disable-next-line no-console
			console.error('Failed to check recommendation feedback:', error);
			setLookupError('We could not check your previous feedback. Please try again.');
			setLookupState('error');
		}
	}, [currentUser?.uid, planId]);

	useEffect(() => {
		setAnswers(createEmptyAnswers());
		setSaveError('');
	}, [planId]);

	useEffect(() => {
		const cachedStatus = getCachedRecommendationFeedbackStatus(currentUser?.uid, planId);
		if (!currentUser?.uid || !planId) {
			setLookupPlanId(planId ?? null);
			setLookupState('ready');
			return;
		}
		if (hasOwn(feedbackStatusByPlanId, planId) || cachedStatus !== undefined) {
			setLookupPlanId(planId);
			setLookupState('ready');
			setLookupError('');
			return;
		}
		checkPreviousFeedback();
	}, [checkPreviousFeedback, currentUser?.uid, feedbackStatusByPlanId, planId]);

	useEffect(
		() => {
			mountedRef.current = true;
			return () => {
				mountedRef.current = false;
				lookupRequestRef.current += 1;
			};
		},
		[],
	);

	useFeedbackDialogFocus({
		dialogRef,
		onClose,
		enabled: open,
	});

	const updateAnswer = (questionId, value) => {
		setAnswers((previous) => ({ ...previous, [questionId]: value }));
		setSaveError('');
	};

	const updateOtherAnswer = (questionId, value) => {
		setAnswers((previous) => ({ ...previous, [`${questionId}_other`]: value }));
		setSaveError('');
	};

	const toggleOption = (question, code) => {
		const currentAnswer = answers[question.id];
		if (question.type === 'multiple_choice') {
			const selectedOptions = Array.isArray(currentAnswer) ? currentAnswer : [];
			const isRemovingOption = selectedOptions.includes(code);
			updateAnswer(
				question.id,
				isRemovingOption
					? selectedOptions.filter((selectedCode) => selectedCode !== code)
					: [...selectedOptions, code],
			);
			if (code === 'other' && isRemovingOption) {
				updateOtherAnswer(question.id, '');
			}
			return;
		}
		updateAnswer(question.id, currentAnswer === code ? null : code);
	};

	const hasAnyAnswer = RECOMMENDATION_FEEDBACK_QUESTIONS.some((question) => {
		const answer = answers[question.id];
		return question.type === 'multiple_choice'
			? Array.isArray(answer) && answer.length > 0
			: answer !== null;
	});

	const saveFeedback = (status) => {
		if (!currentUser?.uid || !goalElement?.id || !planId) return;

		const key = `${currentUser.uid}:${goalElement.id}:${planId}`;
		if (activeFeedbackWriteElementIdsRef.current.has(key)) return;
		setSaveError('');

		const submittedAnswers =
			status === 'skipped'
				? createEmptyAnswers()
				: answers;
		const wasStatusKnown =
			hasOwn(feedbackStatusByPlanId, planId) ||
			getCachedRecommendationFeedbackStatus(currentUser.uid, planId) !== undefined;
		const previousStatus = hasOwn(feedbackStatusByPlanId, planId)
			? feedbackStatusByPlanId[planId]
			: getCachedRecommendationFeedbackStatus(currentUser.uid, planId);
		const write = {
			key,
			payload: {
				uid: currentUser.uid,
				canvasId,
				elementId: goalElement.id,
				planId,
				goal,
				goalSummary: path?.goalSummary || goal,
				planSteps,
				questionSetVersion: RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION,
				answers: submittedAnswers,
				status,
			},
			previousStatus,
			wasStatusKnown,
		};

		activeFeedbackWriteElementIdsRef.current.add(key);
		if (status === 'submitted') {
			setFeedbackStatusByPlanId((previous) => ({
				...previous,
				[planId]: true,
			}));
		}
		advanceAfterSave();
		persistFeedbackWrite(write);
	};

	const retryFeedbackWrite = (write) => {
		if (activeFeedbackWriteElementIdsRef.current.has(write.key)) return;
		activeFeedbackWriteElementIdsRef.current.add(write.key);
		setRetryingFeedbackWriteKeys((previous) => new Set(previous).add(write.key));
		persistFeedbackWrite(write);
	};

	const renderFailedFeedbackWrites = () =>
		failedFeedbackWrites.length > 0 ? (
			<div className="flex flex-col gap-2 rounded-[10px] border border-[#B3261E]/30 bg-white px-3 py-2" role="alert">
				{failedFeedbackWrites.map((write) => (
					<div key={write.key} className="flex flex-wrap items-center justify-between gap-2">
						<p className="text-[14px] leading-5 text-[#B3261E]">
							We could not save feedback for {write.payload.goal}.
						</p>
						<button
							type="button"
							onClick={() => retryFeedbackWrite(write)}
							disabled={retryingFeedbackWriteKeys.has(write.key)}
							className="text-[14px] font-bold text-[#1665c0] underline disabled:opacity-50"
						>
							{retryingFeedbackWriteKeys.has(write.key) ? 'Retrying…' : 'Try again'}
						</button>
					</div>
				))}
			</div>
		) : null;

	const handleNext = () => {
		if (!hasAnyAnswer) {
			setSaveError('Please answer at least one question before continuing.');
			return;
		}
		saveFeedback('submitted');
	};

	const renderLegacyNotice = () => {
		if (!legacyGoalCount) return null;
		return (
			<p className="mt-2 rounded-[10px] bg-[#FFF4DC] px-3 py-2 text-[14px] leading-5 text-[#8A5A00]">
				Some older goals can&apos;t receive feedback yet. We left {legacyGoalCount} out of this walkthrough.
			</p>
		);
	};

	const renderHeader = () => (
		<div className="flex items-start justify-between gap-4 border-b border-[#D3D3D3] bg-white px-5 py-4">
			<div>
				<h2 className="text-[20px] font-bold leading-7 text-[#053254]">
					{goalElement ? 'Give feedback' : 'Recommendation feedback'}
				</h2>
				{goalElement ? (
					<p className="mt-1 text-[15px] leading-[22px] text-[#44546A]">
						{feedbackTitleBeforeGoal}
						<strong className="font-extrabold text-[#053254]">{goal}</strong>
						{feedbackTitleAfterGoal}
					</p>
				) : (
					<p className="mt-1 text-[15px] leading-[22px] text-[#44546A]">
						Share what you thought about your recommended goals.
					</p>
				)}
				{goalElement && goals.length > 0 && (
					<p className="mt-2 text-[14px] font-bold text-[#44546A]">
						Goal {currentGoalIndex + 1} of {goals.length}
					</p>
				)}
				{currentGoalIndex === 0 && renderLegacyNotice()}
			</div>
			<button
				type="button"
				onClick={onClose}
				aria-label="Close feedback"
				className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-[20px] text-[#053254] hover:bg-[#ECF4FA]"
			>
				✕
			</button>
		</div>
	);

	const renderMessage = (message, showClose = true) => (
		<>
			{renderHeader()}
			<div className="flex flex-col gap-4 p-5">
				<p className="text-[16px] leading-6 text-[#111827]">{message}</p>
				{showClose && (
					<button
						type="button"
						onClick={onClose}
						className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC]"
					>
						Close
					</button>
				)}
			</div>
		</>
	);

	const renderExistingFeedbackPrompt = () => (
		<>
			{renderHeader()}
			<div className="flex flex-col gap-4 p-5">
				{renderFailedFeedbackWrites()}
				<p className="text-[16px] leading-6 text-[#111827]">
					You&apos;ve already given feedback on this goal. Want to add more?
				</p>
				<div className="flex flex-wrap gap-2">
					<button
						type="button"
						onClick={() => {
							setFeedbackStatusByPlanId((previous) => ({
								...previous,
								[planId]: false,
							}));
							setLookupPlanId(planId);
							setLookupState('ready');
							setAnswers(createEmptyAnswers());
							setSaveError('');
						}}
						className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC]"
					>
						Write new feedback
					</button>
					<button
						type="button"
						onClick={() => saveFeedback('skipped')}
						className="min-h-[44px] rounded-[10px] border border-[#053254] bg-white px-4 text-[16px] font-bold text-[#053254] hover:bg-[#ECF4FA] disabled:opacity-50"
					>
						Skip
					</button>
				</div>
			</div>
		</>
	);

	const renderQuestion = (question) => (
		<div key={question.id} className="flex flex-col gap-2">
			<p className="text-[16px] font-bold leading-6 text-[#053254]">{question.prompt}</p>
			{question.helperText && (
				<p className="text-[13px] leading-5 text-[#44546A]">{question.helperText}</p>
			)}
			<div className="flex flex-wrap gap-2" role="group" aria-label={question.prompt}>
				{question.options.map((option) => (
					<button
						key={option.code}
						type="button"
						onClick={() => toggleOption(question, option.code)}
						aria-pressed={isOptionSelected(question, option, answers)}
						className={`min-h-11 rounded-full border-2 px-4 py-2 text-[14px] font-bold leading-5 ${
							isOptionSelected(question, option, answers)
								? 'border-[#053254] bg-[#053254] text-white'
								: 'border-[#D3D3D3] bg-white text-[#053254] hover:bg-[#ECF4FA]'
						}`}
					>
						{option.label}
					</button>
				))}
			</div>
			{question.options.some(
				(option) => option.freeText && Array.isArray(answers[question.id]) && answers[question.id].includes(option.code),
			) && (
				<label htmlFor={`recommendation-feedback-${question.id}-other`} className="flex flex-col gap-1">
					<span className="text-[14px] font-bold text-[#44546A]">Please specify</span>
					<input
						id={`recommendation-feedback-${question.id}-other`}
						type="text"
						value={answers[`${question.id}_other`] || ''}
						onChange={(event) => updateOtherAnswer(question.id, event.target.value)}
						maxLength={MAX_OTHER_ANSWER_LENGTH}
						className="w-full rounded-[10px] border border-[#D3D3D3] px-3 py-2 text-[16px] leading-6 text-[#111827] focus:border-[#1665c0] focus:outline-none"
					/>
				</label>
			)}
		</div>
	);

	const renderForm = () => (
		<>
			{renderHeader()}
			<div className="flex min-h-0 flex-1 flex-col">
				<div className="min-h-0 flex-1 overflow-y-auto p-5">
					<div className="flex flex-col gap-5">
						{renderFailedFeedbackWrites()}
						{RECOMMENDATION_FEEDBACK_QUESTIONS.map(renderQuestion)}
						{saveError && (
							<div role="alert">
								<p className="text-[14px] leading-5 text-[#B3261E]">{saveError}</p>
							</div>
						)}
					</div>
				</div>
				<div className="flex flex-shrink-0 flex-wrap justify-end gap-2 border-t border-[#D3D3D3] px-5 pb-5 pt-4">
					<button
						type="button"
						onClick={() => saveFeedback('skipped')}
						className="min-h-[44px] rounded-[10px] border border-[#053254] bg-white px-4 text-[16px] font-bold text-[#053254] hover:bg-[#ECF4FA] disabled:opacity-50"
					>
						Skip
					</button>
					<button
						type="button"
						onClick={handleNext}
						className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC] disabled:opacity-50"
					>
						Next
					</button>
				</div>
			</div>
		</>
	);

	const renderThankYou = () => (
		<>
			<div className="flex items-start justify-between gap-4 border-b border-[#D3D3D3] bg-white px-5 py-4">
				<h2 className="text-[20px] font-bold leading-7 text-[#053254]">Thank you</h2>
				<button
					type="button"
					onClick={onClose}
					aria-label="Close feedback"
					className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-[20px] text-[#053254] hover:bg-[#ECF4FA]"
				>
					✕
				</button>
			</div>
			<div className="flex flex-col gap-4 p-5">
				{renderFailedFeedbackWrites()}
				<p className="text-[16px] leading-6 text-[#111827]">
					Thank you for sharing your feedback.
				</p>
				<button
					type="button"
					onClick={onClose}
					className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC]"
				>
					Done
				</button>
			</div>
		</>
	);

	let content;
	if (isThankYou) {
		content = renderThankYou();
	} else if (!currentUser) {
		content = renderMessage('Sign in to give feedback.');
	} else if (!goals.length) {
		content = renderMessage('Feedback is for goals that have a saved plan.');
	} else if (!goalElement || !planId) {
		content = renderMessage('Feedback is for goals that have a saved plan.');
	} else if (currentLookupState === 'loading') {
		content = renderMessage('Checking your previous feedback…', false);
	} else if (currentLookupState === 'error') {
		content = (
			<>
				{renderHeader()}
				<div className="flex flex-col gap-4 p-5">
					<p className="text-[16px] leading-6 text-[#B3261E]" role="alert">
						{lookupError}
					</p>
					<button
						type="button"
						onClick={checkPreviousFeedback}
						className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC]"
					>
						Try again
					</button>
				</div>
			</>
		);
	} else if (currentHasSubmitted) {
		content = renderExistingFeedbackPrompt();
	} else {
		content = renderForm();
	}

	if (!open) return null;

	return (
		<div className="fixed inset-0 z-[70]" role="presentation" style={{ pointerEvents: 'none' }}>
			<div
				aria-hidden="true"
				className="absolute z-10 bg-[#053254]/[0.18]"
				style={{
					left: 0,
					top: 0,
					width: viewportWidth,
					height: viewportHeight,
					backdropFilter: 'blur(4px)',
					WebkitBackdropFilter: 'blur(4px)',
					pointerEvents: 'none',
					maskImage: spotlightBlurMask,
					WebkitMaskImage: spotlightBlurMask,
				}}
			/>
			{interactionBlockerRegions.map((region) => (
				<div
					key={`interaction-blocker-${region.left}-${region.top}`}
					aria-hidden="true"
					className="absolute z-[11] bg-transparent"
					style={{
						left: region.left,
						top: region.top,
						width: region.width,
						height: region.height,
						pointerEvents: 'auto',
					}}
				/>
			))}
			<div
				className={`fixed z-20 flex items-center justify-center ${
					goalElement && !isThankYou
						? `inset-y-0 w-1/2 p-6 ${boardSide === 'left' ? 'right-0' : 'left-0'}`
						: 'inset-0 p-4'
				}`}
			>
				<div
					ref={dialogRef}
					className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[#ECF4FA] shadow-2xl"
					role="dialog"
					aria-modal="true"
					aria-label="Recommendation feedback"
					data-preserve-goal-stack-open="true"
					tabIndex={-1}
					style={{ pointerEvents: 'auto' }}
				>
					{content}
				</div>
			</div>
		</div>
	);
};

RecommendationFeedbackModal.propTypes = {
	open: PropTypes.bool.isRequired,
	canvasId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
	currentUser: PropTypes.shape({ uid: PropTypes.string }),
	goals: PropTypes.arrayOf(
		PropTypes.shape({
			id: PropTypes.string,
			path: PropTypes.shape({
				planId: PropTypes.string,
				goal: PropTypes.string,
				goalSummary: PropTypes.string,
				steps: PropTypes.arrayOf(
					PropTypes.shape({
						order: PropTypes.number,
						title: PropTypes.string,
						why: PropTypes.string,
						resources: PropTypes.arrayOf(PropTypes.shape({})),
						subpath: PropTypes.shape({
							steps: PropTypes.arrayOf(PropTypes.shape({})),
						}),
					}),
				),
			}),
		}),
	),
	legacyGoalCount: PropTypes.number,
	getGoalPaneSide: PropTypes.func.isRequired,
	onGoalFocus: PropTypes.func.isRequired,
	spotlightRect: PropTypes.shape({
		left: PropTypes.number.isRequired,
		top: PropTypes.number.isRequired,
		width: PropTypes.number.isRequired,
		height: PropTypes.number.isRequired,
	}),
	onRestoreViewport: PropTypes.func.isRequired,
	onClose: PropTypes.func.isRequired,
};

RecommendationFeedbackModal.defaultProps = {
	currentUser: null,
	goals: [],
	legacyGoalCount: 0,
	spotlightRect: null,
};

export default RecommendationFeedbackModal;
