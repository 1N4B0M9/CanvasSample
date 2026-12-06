import { createPortal } from 'react-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Box } from '@mui/material';
import {
	DataGrid,
	GridToolbarColumnsButton,
	GridToolbarContainer,
	GridToolbarDensitySelector,
	GridToolbarFilterButton,
} from '@mui/x-data-grid';
import { Colors } from '../../../constants/Colors';
import useFeedbackDialogFocus from '../../../components/Canvas/Feedback/useFeedbackDialogFocus';
import {
	fetchAllRecommendationFeedback,
	fetchRecommendationFeedbackParticipants,
} from '../../../firebase/recommendationFeedbackAdmin';
import { RECOMMENDATION_FEEDBACK_QUESTIONS } from '../../../components/Canvas/Feedback/recommendationFeedbackQuestions';

const NEW_YORK_TIME_ZONE = 'America/New_York';
const V1_RECOMMENDATION_FEEDBACK_QUESTIONS = [
	{
		id: 'prior_recommendations',
		type: 'written',
		prompt: 'Have you seen recommendations like these before? If not, what seems new to you?',
	},
	{
		id: 'confidence',
		type: 'rating',
		prompt: 'How confident are you that this would help you?',
	},
	{
		id: 'evaluation',
		type: 'written',
		prompt: 'How would you evaluate this?',
	},
	{
		id: 'other_recommendations',
		type: 'written',
		prompt: 'What other recommendations would help you with this goal?',
	},
];
const QUESTION_SETS = {
	v1: V1_RECOMMENDATION_FEEDBACK_QUESTIONS,
	v2: RECOMMENDATION_FEEDBACK_QUESTIONS,
};

function getQuestionsForVersion(version) {
	return QUESTION_SETS[version] || RECOMMENDATION_FEEDBACK_QUESTIONS;
}

function getDateTimeParts(date) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: NEW_YORK_TIME_ZONE,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
	}).formatToParts(date);

	return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}

function getNewYorkDateInputValue(date = new Date()) {
	const parts = getDateTimeParts(date);
	return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(dateValue, numberOfDays) {
	const [year, month, day] = dateValue.split('-').map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	date.setUTCDate(date.getUTCDate() + numberOfDays);
	return date.toISOString().slice(0, 10);
}

function getNewYorkOffsetMilliseconds(date) {
	const parts = getDateTimeParts(date);
	const localAsUtc = Date.UTC(
		Number(parts.year),
		Number(parts.month) - 1,
		Number(parts.day),
		Number(parts.hour),
		Number(parts.minute),
		Number(parts.second),
	);
	return localAsUtc - date.getTime();
}

function newYorkMidnightToDate(dateValue) {
	const [year, month, day] = dateValue.split('-').map(Number);
	const candidate = new Date(Date.UTC(year, month - 1, day));
	return new Date(candidate.getTime() - getNewYorkOffsetMilliseconds(candidate));
}

function getDateRange(fromDate, toDate) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
		return null;
	}

	const from = newYorkMidnightToDate(fromDate);
	const to = newYorkMidnightToDate(addDays(toDate, 1));
	if (from >= to) return null;
	return { from, to };
}

function formatNewYorkDateTime(timestamp) {
	let date = null;
	if (timestamp?.toDate) {
		date = timestamp.toDate();
	} else if (timestamp instanceof Date) {
		date = timestamp;
	}
	if (!date) return '—';
	const parts = getDateTimeParts(date);
	return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function getFeedbackDate(document) {
	const feedback = document.data();
	return {
		id: document.id,
		...feedback,
		createdDate: formatNewYorkDateTime(feedback.createdAt),
	};
}

function getAnswer(feedback, answerId) {
	const answer = feedback.answers?.[answerId];
	return answer === null || answer === undefined || answer === '' ? '—' : String(answer);
}

function formatParticipant(feedback, profiles) {
	const profile = profiles[feedback.uid] || {};
	return {
		...feedback,
		participantName: profile.name || '',
		participantEmail: profile.email || '',
		participant: profile.name || profile.email || feedback.uid || '—',
		priorRecommendations: getAnswer(feedback, 'prior_recommendations'),
		evaluationAnswer: getAnswer(feedback, 'evaluation'),
		otherRecommendations: getAnswer(feedback, 'other_recommendations'),
	};
}

function getCountLabel(countLoading, totalCount) {
	if (countLoading) return 'Counting responses…';
	if (totalCount === null) return '';
	return `${totalCount} response${totalCount === 1 ? '' : 's'}`;
}

function renderTruncatedCell(params) {
	const value = params.value || '—';
	return (
		<span className="block w-full truncate" title={value}>
			{value}
		</span>
	);
}

function formatPlanDetails(planSteps) {
	if (!Array.isArray(planSteps) || planSteps.length === 0) return '';

	return planSteps
		.map((step, index) => {
			const lines = [
				`${index + 1}. ${step.title || 'Untitled step'}`,
				`   Why: ${step.why || '—'}`,
				'   Resources:',
			];
			if (Array.isArray(step.resources) && step.resources.length > 0) {
				lines.push(
					...step.resources.map(
						(resource) =>
							`     - Name: ${resource.name || '—'} | Phone: ${resource.phone || '—'} | URL: ${resource.url || '—'}`,
					),
				);
			} else {
				lines.push('     - None');
			}
			if (Array.isArray(step.substeps) && step.substeps.length > 0) {
				lines.push('   Substeps:');
				lines.push(
					...step.substeps.map(
						(substep) => `     - ${substep.title || 'Untitled substep'}: ${substep.detail || '—'}`,
					),
				);
			}
			return lines.join('\n');
		})
		.join('\n\n');
}

function FeedbackToolbar({
	fromDate,
	toDate,
	onFromDateChange,
	onToDateChange,
	responseCount,
	countLoading,
	downloadCsv,
	csvLoading,
	hasValidRange,
	rangeError,
}) {
	return (
		<GridToolbarContainer sx={{ justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
			<div className="flex flex-wrap items-center gap-1">
				<GridToolbarColumnsButton />
				<GridToolbarFilterButton />
				<GridToolbarDensitySelector />
			</div>
			<div className="flex flex-wrap items-end justify-end gap-2">
				<label htmlFor="feedback-from-date" className="flex flex-col text-[12px] font-bold text-[#053254]">
					From
					<input
						id="feedback-from-date"
						type="date"
						value={fromDate}
						onChange={(event) => onFromDateChange(event.target.value)}
						className="min-h-[36px] rounded border border-[#AAB7C4] px-2 text-[14px] font-normal text-[#111827]"
					/>
				</label>
				<label htmlFor="feedback-to-date" className="flex flex-col text-[12px] font-bold text-[#053254]">
					To
					<input
						id="feedback-to-date"
						type="date"
						value={toDate}
						onChange={(event) => onToDateChange(event.target.value)}
						className="min-h-[36px] rounded border border-[#AAB7C4] px-2 text-[14px] font-normal text-[#111827]"
					/>
				</label>
				<span className="pb-2 text-[14px] text-[#44546A]">{getCountLabel(countLoading, responseCount)}</span>
				<button
					type="button"
					onClick={downloadCsv}
					disabled={!hasValidRange || csvLoading}
					className="min-h-[36px] rounded bg-[#053254] px-3 text-[14px] font-bold text-white hover:bg-[#053254CC] disabled:cursor-not-allowed disabled:opacity-60"
				>
					{csvLoading ? 'Preparing CSV…' : 'Download CSV'}
				</button>
			</div>
			{rangeError && <p className="basis-full text-right text-[13px] text-[#B3261E]">{rangeError}</p>}
		</GridToolbarContainer>
	);
}

FeedbackToolbar.propTypes = {
	fromDate: PropTypes.string.isRequired,
	toDate: PropTypes.string.isRequired,
	onFromDateChange: PropTypes.func.isRequired,
	onToDateChange: PropTypes.func.isRequired,
	responseCount: PropTypes.number,
	countLoading: PropTypes.bool.isRequired,
	downloadCsv: PropTypes.func.isRequired,
	csvLoading: PropTypes.bool.isRequired,
	hasValidRange: PropTypes.bool.isRequired,
	rangeError: PropTypes.string,
};

FeedbackToolbar.defaultProps = {
	responseCount: null,
	rangeError: '',
};

function FeedbackNoRowsOverlay() {
	return (
		<div className="flex h-full items-center justify-center p-8 text-[15px] text-[#44546A]">
			No responses in this date range.
		</div>
	);
}

function escapeCsvCell(value) {
	const stringValue = String(value ?? '');
	const safeValue = /^[=+\-@]/.test(stringValue) ? `'${stringValue}` : stringValue;
	return `"${safeValue.replace(/"/g, '""')}"`;
}

function buildCsv(documents, profiles) {
	const versions = [...new Set(documents.map((document) => document.data().questionSetVersion).filter(Boolean))];
	if (versions.length === 0) versions.push('v2');
	const questionColumns = versions.flatMap((version) =>
		getQuestionsForVersion(version).map((question) => ({ question, version })),
	);
	const includeVersionInHeader = versions.length > 1;
	const headers = [
		'created_at_eastern',
		'uid',
		'participant_name',
		'participant_email',
		'status',
		'goal',
		'goal_summary',
		'plan_id',
		'element_id',
		'board',
		'plan_details',
		'question_set_version',
		...questionColumns.map(({ question, version }) =>
			includeVersionInHeader ? `${question.prompt} (${version})` : question.prompt,
		),
	];
	const rows = documents.map((document) => {
		const feedback = document.data();
		const profile = profiles[feedback.uid] || {};
		return [
			formatNewYorkDateTime(feedback.createdAt),
			feedback.uid,
			profile.name || '',
			profile.email || '',
			feedback.status,
			feedback.goal,
			feedback.goalSummary,
			feedback.planId,
			feedback.elementId,
			Number.isFinite(Number(feedback.canvasId)) ? Number(feedback.canvasId) + 1 : '',
			formatPlanDetails(feedback.planSteps),
			feedback.questionSetVersion,
			...questionColumns.map(({ question, version }) =>
				feedback.questionSetVersion === version ? (feedback.answers?.[question.id] ?? '') : '',
			),
		];
	});

	return `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}\r\n`;
}

function FeedbackDetailsModal({ feedback, onClose, getRestoreFocusElement }) {
	const dialogRef = useRef(null);
	const restoreFocusElement = getRestoreFocusElement();

	useFeedbackDialogFocus({
		dialogRef,
		onClose,
		restoreFocusElement,
	});

	return createPortal(
		<div
			className="fixed inset-0 z-[1300] flex items-center justify-center bg-[#053254]/50 p-4"
			role="presentation"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div
				ref={dialogRef}
				className="flex max-h-[calc(100vh-64px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white p-6 shadow-24"
				role="dialog"
				aria-modal="true"
				aria-labelledby="feedback-details-title"
			>
				<div className="flex flex-shrink-0 items-start justify-between gap-4 border-b border-[#D3D3D3] pb-4">
					<div>
						<h2 id="feedback-details-title" className="text-[23px] font-bold leading-7 text-[#053254]">
							Recommendation feedback
						</h2>
						<p className="mt-1 text-[14px] text-[#44546A]">{feedback.createdDate}</p>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="rounded-lg px-3 py-2 text-[15px] font-bold text-[#053254] hover:bg-[#ECF4FA]"
					>
						Close
					</button>
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto">
					<div className="mt-5 grid gap-3 sm:grid-cols-2">
						<div>
							<p className="text-[13px] font-bold uppercase tracking-wide text-[#44546A]">Participant</p>
							<p className="mt-1 text-[16px] text-[#111827]">{feedback.participant}</p>
						</div>
						<div>
							<p className="text-[13px] font-bold uppercase tracking-wide text-[#44546A]">Status</p>
							<p className="mt-1 text-[16px] capitalize text-[#111827]">{feedback.status || '—'}</p>
						</div>
						<div className="sm:col-span-2">
							<p className="text-[13px] font-bold uppercase tracking-wide text-[#44546A]">Goal</p>
							<p className="mt-1 text-[16px] text-[#111827]">{feedback.goal || '—'}</p>
						</div>
					</div>

					<div className="mt-6 border-t border-[#D3D3D3] pt-5">
						<h3 className="text-[18px] font-bold text-[#053254]">Answers</h3>
						<div className="mt-3 flex flex-col gap-4">
							{getQuestionsForVersion(feedback.questionSetVersion).map((question) => (
								<div key={question.id}>
									<p className="text-[15px] font-bold text-[#111827]">{question.prompt}</p>
									<p className="mt-1 whitespace-pre-wrap text-[15px] leading-6 text-[#44546A]">
										{getAnswer(feedback, question.id)}
										{question.type === 'rating' && feedback.answers?.[question.id] ? ' / 5' : ''}
									</p>
								</div>
							))}
						</div>
					</div>

					<div className="mt-6 border-t border-[#D3D3D3] pt-5">
						<h3 className="text-[18px] font-bold text-[#053254]">Full plan</h3>
						{feedback.planSteps?.length ? (
							<div className="mt-3 flex flex-col gap-4">
								{feedback.planSteps.map((step, index) => (
									<div
										key={`${feedback.id}-${step.title || 'step'}`}
										className="rounded-xl border border-[#D3D3D3] bg-[#F7FBFE] p-4"
									>
										<h4 className="text-[16px] font-bold text-[#053254]">
											{index + 1}. {step.title || 'Untitled step'}
										</h4>
										<p className="mt-2 text-[15px] leading-6 text-[#111827]">
											<strong>Why:</strong> {step.why || '—'}
										</p>
										<p className="mt-2 text-[15px] font-bold text-[#053254]">Resources:</p>
										{step.resources?.length ? (
											<ul className="mt-1 flex flex-col gap-1 pl-5 text-[14px] leading-5 text-[#44546A]">
												{step.resources.map((resource) => (
													<li key={`${resource.name}-${resource.phone}-${resource.url}`}>
														<span>{resource.name || '—'}</span>
														<span> · Phone: {resource.phone || '—'}</span>
														{resource.url ? (
															<>
																{' · '}
																<a
																	href={resource.url}
																	target="_blank"
																	rel="noopener noreferrer"
																	className="text-[#1665c0] underline-offset-2 hover:underline"
																>
																	{resource.url}
																</a>
															</>
														) : (
															<span> · URL: —</span>
														)}
													</li>
												))}
											</ul>
										) : (
											<p className="mt-1 text-[14px] text-[#44546A]">None</p>
										)}
										{step.substeps?.length > 0 && (
											<>
												<p className="mt-3 text-[15px] font-bold text-[#053254]">Substeps:</p>
												<ul className="mt-1 list-disc space-y-1 pl-5 text-[14px] leading-5 text-[#44546A]">
													{step.substeps.map((substep) => (
														<li key={`${substep.title}-${substep.detail}`}>
															<strong>{substep.title || 'Untitled substep'}</strong>: {substep.detail || '—'}
														</li>
													))}
												</ul>
											</>
										)}
									</div>
								))}
							</div>
						) : (
							<p className="mt-2 text-[15px] text-[#44546A]">No plan details recorded.</p>
						)}
					</div>
				</div>
			</div>
		</div>,
		document.body,
	);
}

FeedbackDetailsModal.propTypes = {
	feedback: PropTypes.shape({
		id: PropTypes.string.isRequired,
		createdDate: PropTypes.string.isRequired,
		participant: PropTypes.string.isRequired,
		status: PropTypes.string,
		goal: PropTypes.string,
		answers: PropTypes.shape({
			prior_recommendations: PropTypes.string,
			confidence: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
			evaluation: PropTypes.string,
			other_recommendations: PropTypes.string,
		}),
		planSteps: PropTypes.arrayOf(
			PropTypes.shape({
				title: PropTypes.string,
				why: PropTypes.string,
				resources: PropTypes.arrayOf(
					PropTypes.shape({
						name: PropTypes.string,
						phone: PropTypes.string,
						url: PropTypes.string,
					}),
				),
				substeps: PropTypes.arrayOf(
					PropTypes.shape({
						title: PropTypes.string,
						detail: PropTypes.string,
					}),
				),
			}),
		),
	}).isRequired,
	onClose: PropTypes.func.isRequired,
	getRestoreFocusElement: PropTypes.func.isRequired,
};

function RecommendationFeedback() {
	const today = useMemo(() => getNewYorkDateInputValue(), []);
	const [fromDate, setFromDate] = useState(() => addDays(today, -29));
	const [toDate, setToDate] = useState(today);
	const [feedbackRows, setFeedbackRows] = useState([]);
	const [loading, setLoading] = useState(false);
	const [csvLoading, setCsvLoading] = useState(false);
	const [error, setError] = useState('');
	const [csvError, setCsvError] = useState('');
	const [selectedFeedback, setSelectedFeedback] = useState(null);
	const feedbackTriggerRef = useRef(null);
	const [refreshToken, setRefreshToken] = useState(0);
	const requestId = useRef(0);
	const range = useMemo(() => getDateRange(fromDate, toDate), [fromDate, toDate]);
	let rangeError = '';
	if (!range && fromDate && toDate) {
		rangeError = fromDate > toDate ? 'The From date must be on or before the To date.' : 'Enter valid dates to load feedback.';
	}

	useEffect(() => {
		setFeedbackRows([]);
		setSelectedFeedback(null);
	}, [fromDate, toDate]);

	useEffect(() => {
		if (!range) {
			setLoading(false);
			return undefined;
		}

		let active = true;
		const currentRequestId = requestId.current + 1;
		requestId.current = currentRequestId;
		setLoading(true);
		setError('');

		fetchAllRecommendationFeedback(range)
			.then(async (documents) => {
				const profiles = await fetchRecommendationFeedbackParticipants(
					documents.map((document) => document.data().uid),
				);
				if (!active || currentRequestId !== requestId.current) return;
				setFeedbackRows(documents.map((document) => formatParticipant(getFeedbackDate(document), profiles)));
			})
			.catch((loadError) => {
				if (active && currentRequestId === requestId.current) {
					setError(loadError.message || 'Could not load recommendation feedback.');
					setFeedbackRows([]);
				}
			})
			.finally(() => {
				if (active && currentRequestId === requestId.current) setLoading(false);
			});

		return () => {
			active = false;
		};
	}, [range, refreshToken]);

	const downloadCsv = useCallback(async () => {
		if (!range) return;
		setCsvLoading(true);
		setCsvError('');
		try {
			const documents = await fetchAllRecommendationFeedback(range);
			const profiles = await fetchRecommendationFeedbackParticipants(
				documents.map((document) => document.data().uid),
			);
			const blob = new Blob([buildCsv([...documents].reverse(), profiles)], { type: 'text/csv;charset=utf-8' });
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = `recommendation_feedback_${fromDate}_to_${toDate}.csv`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			URL.revokeObjectURL(url);
		} catch (downloadError) {
			setCsvError(downloadError.message || 'Could not download recommendation feedback.');
		} finally {
			setCsvLoading(false);
		}
	}, [fromDate, range, toDate]);

	const columns = useMemo(
		() => [
			{ headerName: 'Date and time', field: 'createdDate', minWidth: 165 },
			{
				headerName: 'Participant',
				field: 'participant',
				minWidth: 180,
				flex: 0.8,
				renderCell: renderTruncatedCell,
			},
			{ headerName: 'Goal', field: 'goal', minWidth: 180, flex: 0.8, renderCell: renderTruncatedCell },
			{
				headerName: 'Status',
				field: 'status',
				minWidth: 100,
				renderCell: (params) => <span className="capitalize">{params.value || '—'}</span>,
			},
			{
				headerName: 'Rating',
				field: 'rating',
				minWidth: 80,
				renderCell: (params) => params.value ?? '—',
			},
			{
				headerName: 'Prior recommendations',
				field: 'priorRecommendations',
				minWidth: 220,
				flex: 1,
				renderCell: renderTruncatedCell,
			},
			{
				headerName: 'Evaluation',
				field: 'evaluationAnswer',
				minWidth: 220,
				flex: 1,
				renderCell: renderTruncatedCell,
			},
			{
				headerName: 'Other recommendations',
				field: 'otherRecommendations',
				minWidth: 220,
				flex: 1,
				renderCell: renderTruncatedCell,
			},
		],
		[],
	);
	const responseCount = loading ? null : feedbackRows.length;

	return (
		<div style={{ padding: '1rem', marginTop: '3rem' }}>
			<div className="mx-auto max-w-[1500px] px-5 py-8">
				<h1 className="text-[28px] font-bold leading-9 text-[#053254]">Recommendation feedback</h1>
				<p className="mt-1 text-[16px] leading-6 text-[#44546A]">
					Review feedback submitted about AI-generated goal plans.
				</p>
				{error && (
					<div className="mt-4 rounded-xl bg-[#FDF2F2] p-4 text-[16px] text-[#B3261E]">
						{error}
						<button
							type="button"
							onClick={() => setRefreshToken((currentToken) => currentToken + 1)}
							className="ml-2 font-bold underline"
						>
							Try again
						</button>
					</div>
				)}
				{csvError && <p className="mt-4 rounded-xl bg-[#FDF2F2] p-4 text-[15px] text-[#B3261E]">{csvError}</p>}
			</div>
			<Box
				sx={{
					background: Colors.backgroundColor,
					padding: '1rem',
					marginTop: '10rem',
					height: 'auto',
					borderRadius: '1rem',
					boxShadow: 'rgba(0, 0, 0, 0.35) 0px 5px 15px',
					margin: 'auto',
					width: '95%',
				}}
			>
				<DataGrid
					autoHeight
					rows={feedbackRows}
					columns={columns}
					loading={loading}
					initialState={{
						pagination: {
							paginationModel: { page: 0, pageSize: 25 },
						},
					}}
					pageSizeOptions={[10, 25, 50]}
					components={{
						Toolbar: FeedbackToolbar,
						NoRowsOverlay: FeedbackNoRowsOverlay,
					}}
					componentsProps={{
						toolbar: {
							fromDate,
							toDate,
							onFromDateChange: setFromDate,
							onToDateChange: setToDate,
							responseCount,
							countLoading: loading,
							downloadCsv,
							csvLoading,
							hasValidRange: Boolean(range),
							rangeError,
						},
					}}
					disableRowSelectionOnClick
					onRowClick={(params, event) => {
						feedbackTriggerRef.current = event.currentTarget;
						setSelectedFeedback(params.row);
					}}
					sx={{
						'&.css-1knaqv7-MuiButtonBase-root-MuiButton-root': {
							color: '#000',
						},
					}}
				/>
			</Box>
			{selectedFeedback && (
				<FeedbackDetailsModal
					feedback={selectedFeedback}
					onClose={() => setSelectedFeedback(null)}
					getRestoreFocusElement={() => feedbackTriggerRef.current}
				/>
			)}
		</div>
	);
}

export default RecommendationFeedback;
