import React, { useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { createRecommendationFeedback, hasSubmittedRecommendationFeedback } from '../../../firebase/recommendationFeedback';
import {
	RECOMMENDATION_FEEDBACK_QUESTIONS,
	RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION,
	RECOMMENDATION_FEEDBACK_TITLE,
} from './recommendationFeedbackQuestions';
import useFeedbackDialogFocus from './useFeedbackDialogFocus';

const MAX_OTHER_ANSWER_LENGTH = 500;

const createEmptyAnswers = () => {
	const emptyAnswers = Object.fromEntries(
		RECOMMENDATION_FEEDBACK_QUESTIONS.map((question) => [
			question.id,
			question.type === 'multiple_choice' ? [] : '',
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

const RecommendationFeedbackModal = ({ canvasId, currentUser, goals, legacyGoalCount, onClose }) => {
	const [currentGoalIndex, setCurrentGoalIndex] = useState(0);
	const [isThankYou, setIsThankYou] = useState(false);
	const [lookupState, setLookupState] = useState('loading');
	const [lookupError, setLookupError] = useState('');
	const [hasSubmitted, setHasSubmitted] = useState(false);
	const [answers, setAnswers] = useState(createEmptyAnswers);
	const [rating, setRating] = useState(null);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState('');
	const [failedAction, setFailedAction] = useState(null);
	const dialogRef = useRef(null);
	const lookupRequestRef = useRef(0);
	const mountedRef = useRef(true);
	const goalElement = goals[currentGoalIndex] ?? null;
	const path = goalElement?.path;
	const planId = path?.planId;
	const goal = path?.goal || path?.goalSummary || 'this goal';
	const [feedbackTitleBeforeGoal, feedbackTitleAfterGoal] = RECOMMENDATION_FEEDBACK_TITLE.split('{goal}');
	const planSteps = useMemo(() => getPlanSteps(path), [path]);

	const advanceAfterSave = () => {
		if (currentGoalIndex < goals.length - 1) {
			setCurrentGoalIndex((index) => index + 1);
			return;
		}
		setIsThankYou(true);
	};

	const checkPreviousFeedback = React.useCallback(async () => {
		const requestId = lookupRequestRef.current + 1;
		lookupRequestRef.current = requestId;
		const requestedPlanId = planId;
		if (!currentUser?.uid || !planId) {
			setLookupState('ready');
			return;
		}

		setLookupState('loading');
		setLookupError('');
		try {
			const submitted = await hasSubmittedRecommendationFeedback(currentUser.uid, planId);
			if (!mountedRef.current || requestId !== lookupRequestRef.current || requestedPlanId !== planId) return;
			setHasSubmitted(submitted);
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
		setRating(null);
		setHasSubmitted(false);
		setSaveError('');
		setFailedAction(null);
		setLookupState('loading');
		checkPreviousFeedback();
	}, [checkPreviousFeedback]);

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
		closeDisabled: saving,
	});

	const updateAnswer = (questionId, value) => {
		setAnswers((previous) => ({ ...previous, [questionId]: value }));
		setSaveError('');
		setFailedAction(null);
	};

	const updateOtherAnswer = (questionId, value) => {
		setAnswers((previous) => ({ ...previous, [`${questionId}_other`]: value }));
		setSaveError('');
		setFailedAction(null);
	};

	const toggleOption = (question, code) => {
		const currentAnswer = answers[question.id];
		if (question.type === 'multiple_choice') {
			const selectedOptions = Array.isArray(currentAnswer) ? currentAnswer : [];
			updateAnswer(
				question.id,
				selectedOptions.includes(code)
					? selectedOptions.filter((selectedCode) => selectedCode !== code)
					: [...selectedOptions, code],
			);
			return;
		}
		updateAnswer(question.id, currentAnswer === code ? '' : code);
	};

	const hasAnyAnswer = RECOMMENDATION_FEEDBACK_QUESTIONS.some((question) => {
		const answer = answers[question.id];
		return question.type === 'multiple_choice'
			? Array.isArray(answer) && answer.length > 0
			: typeof answer === 'string' && answer.length > 0;
	});

	const saveFeedback = async (status) => {
		if (!currentUser?.uid || !goalElement?.id || !planId || saving) return;

		setSaving(true);
		setSaveError('');
		setFailedAction(null);

		const submittedAnswers =
			status === 'skipped'
				? createEmptyAnswers()
				: answers;

		try {
			await createRecommendationFeedback({
				uid: currentUser.uid,
				canvasId,
				elementId: goalElement.id,
				planId,
				goal,
				goalSummary: path?.goalSummary || goal,
				planSteps,
				questionSetVersion: RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION,
				answers: submittedAnswers,
				rating: status === 'skipped' ? null : rating,
				status,
			});
			advanceAfterSave();
		} catch (error) {
			// eslint-disable-next-line no-console
			console.error('Failed to save recommendation feedback:', error);
			setSaveError('We could not save this. Please try again.');
			setFailedAction(status);
		} finally {
			setSaving(false);
		}
	};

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
				disabled={saving}
				aria-label="Close feedback"
				className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-[20px] text-[#053254] hover:bg-[#ECF4FA] disabled:opacity-50"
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
				<p className="text-[16px] leading-6 text-[#111827]">
					You&apos;ve already given feedback on this goal. Want to add more?
				</p>
				<div className="flex flex-wrap gap-2">
					<button
						type="button"
						onClick={() => {
							setHasSubmitted(false);
							setAnswers(createEmptyAnswers());
							setSaveError('');
							setFailedAction(null);
						}}
						className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC]"
					>
						Write new feedback
					</button>
					<button
						type="button"
						onClick={() => saveFeedback('skipped')}
						disabled={saving}
						className="min-h-[44px] rounded-[10px] border border-[#053254] bg-white px-4 text-[16px] font-bold text-[#053254] hover:bg-[#ECF4FA] disabled:opacity-50"
					>
						{saving ? 'Saving…' : 'Skip'}
					</button>
				</div>
				{saveError && (
					<div className="flex flex-wrap items-center gap-2" role="alert">
						<p className="text-[14px] leading-5 text-[#B3261E]">{saveError}</p>
						{failedAction && (
							<button
								type="button"
								onClick={() => saveFeedback(failedAction)}
								disabled={saving}
								className="text-[14px] font-bold text-[#1665c0] underline disabled:opacity-50"
							>
								Try again
							</button>
						)}
					</div>
				)}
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
			<div className="flex flex-col gap-5 overflow-y-auto p-5">
				{RECOMMENDATION_FEEDBACK_QUESTIONS.map(renderQuestion)}
				{saveError && (
					<div className="flex flex-wrap items-center gap-2" role="alert">
						<p className="text-[14px] leading-5 text-[#B3261E]">{saveError}</p>
						{failedAction && (
							<button
								type="button"
								onClick={() => saveFeedback(failedAction)}
								disabled={saving}
								className="text-[14px] font-bold text-[#1665c0] underline disabled:opacity-50"
							>
								Try again
							</button>
						)}
					</div>
				)}
				<div className="flex flex-wrap justify-end gap-2 border-t border-[#D3D3D3] pt-4">
					<button
						type="button"
						onClick={() => saveFeedback('skipped')}
						disabled={saving}
						className="min-h-[44px] rounded-[10px] border border-[#053254] bg-white px-4 text-[16px] font-bold text-[#053254] hover:bg-[#ECF4FA] disabled:opacity-50"
					>
						{saving && failedAction === 'skipped' ? 'Saving…' : 'Skip'}
					</button>
					<button
						type="button"
						onClick={handleNext}
						disabled={saving}
						className="min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[16px] font-bold text-white hover:bg-[#053254CC] disabled:opacity-50"
					>
						{saving && failedAction === 'submitted' ? 'Saving…' : 'Next'}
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
	} else if (lookupState === 'loading') {
		content = renderMessage('Checking your previous feedback…', false);
	} else if (lookupState === 'error') {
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
	} else if (hasSubmitted) {
		content = renderExistingFeedbackPrompt();
	} else {
		content = renderForm();
	}

	return (
		<div
			ref={dialogRef}
			className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
			role="dialog"
			aria-modal="true"
			aria-label="Recommendation feedback"
			tabIndex={-1}
		>
			<div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[#ECF4FA] shadow-2xl">
				{content}
			</div>
		</div>
	);
};

RecommendationFeedbackModal.propTypes = {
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
	onClose: PropTypes.func.isRequired,
};

RecommendationFeedbackModal.defaultProps = {
	currentUser: null,
	goals: [],
	legacyGoalCount: 0,
};

export default RecommendationFeedbackModal;
