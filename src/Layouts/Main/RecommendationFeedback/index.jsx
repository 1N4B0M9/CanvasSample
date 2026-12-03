import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
	RECOMMENDATION_FEEDBACK_PAGE_SIZE,
	countRecommendationFeedback,
	fetchAllRecommendationFeedback,
	fetchRecommendationFeedbackPage,
	fetchRecommendationFeedbackParticipants,
} from '../../../firebase/recommendationFeedbackAdmin';
import { RECOMMENDATION_FEEDBACK_QUESTIONS, RECOMMENDATION_FEEDBACK_QUESTION_IDS } from '../../../components/Canvas/Feedback/recommendationFeedbackQuestions';

const NEW_YORK_TIME_ZONE = 'America/New_York';
const ANSWER_COLUMNS = RECOMMENDATION_FEEDBACK_QUESTION_IDS;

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

function formatParticipant(feedback, profiles) {
	const profile = profiles[feedback.uid] || {};
	return {
		...feedback,
		participantName: profile.name || '',
		participantEmail: profile.email || '',
		participant: profile.name || profile.email || feedback.uid || '—',
	};
}

function getAnswer(feedback, answerId) {
	const answer = feedback.answers?.[answerId];
	return answer === null || answer === undefined || answer === '' ? '—' : String(answer);
}

function getCountLabel(countLoading, totalCount) {
	if (countLoading) return 'Counting responses…';
	if (totalCount === null) return '';
	return `${totalCount} response${totalCount === 1 ? '' : 's'}`;
}

function escapeCsvCell(value) {
	const stringValue = String(value ?? '');
	const safeValue = /^[=+\-@]/.test(stringValue) ? `'${stringValue}` : stringValue;
	return `"${safeValue.replace(/"/g, '""')}"`;
}

function buildCsv(documents, profiles) {
	const headers = [
		'created_at',
		'uid',
		'participant name',
		'participant email',
		'status',
		'goal',
		'goal_summary',
		'plan_id',
		'element_id',
		'canvas_id',
		'step_titles',
		'question_set_version',
		'rating',
		...ANSWER_COLUMNS,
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
			feedback.canvasId,
			Array.isArray(feedback.stepTitles) ? feedback.stepTitles.join(' | ') : '',
			feedback.questionSetVersion,
			feedback.rating,
			...ANSWER_COLUMNS.map((answerId) => feedback.answers?.[answerId] ?? ''),
		];
	});

	return `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}\r\n`;
}

function FeedbackDetailsModal({ feedback, onClose }) {
	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-[#053254]/50 p-4"
			role="presentation"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div
				className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-24"
				role="dialog"
				aria-modal="true"
				aria-labelledby="feedback-details-title"
			>
				<div className="flex items-start justify-between gap-4">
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
						{RECOMMENDATION_FEEDBACK_QUESTIONS.map((question) => (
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
					<h3 className="text-[18px] font-bold text-[#053254]">Plan step titles</h3>
					{feedback.stepTitles?.length ? (
						<ol className="mt-3 list-decimal space-y-1 pl-5 text-[15px] leading-6 text-[#44546A]">
							{feedback.stepTitles.map((stepTitle) => (
								<li key={`${feedback.id}-${stepTitle}`}>{stepTitle}</li>
							))}
						</ol>
					) : (
						<p className="mt-2 text-[15px] text-[#44546A]">No step titles recorded.</p>
					)}
				</div>
			</div>
		</div>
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
		stepTitles: PropTypes.arrayOf(PropTypes.string),
	}).isRequired,
	onClose: PropTypes.func.isRequired,
};

function RecommendationFeedback() {
	const today = useMemo(() => getNewYorkDateInputValue(), []);
	const [fromDate, setFromDate] = useState(() => addDays(today, -29));
	const [toDate, setToDate] = useState(today);
	const [feedbackRows, setFeedbackRows] = useState([]);
	const [page, setPage] = useState(0);
	const [pageCursors, setPageCursors] = useState([]);
	const [totalCount, setTotalCount] = useState(null);
	const [loading, setLoading] = useState(false);
	const [countLoading, setCountLoading] = useState(false);
	const [csvLoading, setCsvLoading] = useState(false);
	const [error, setError] = useState('');
	const [csvError, setCsvError] = useState('');
	const [selectedFeedback, setSelectedFeedback] = useState(null);
	const [refreshToken, setRefreshToken] = useState(0);
	const requestId = useRef(0);
	const range = useMemo(() => getDateRange(fromDate, toDate), [fromDate, toDate]);
	const pageCursor = page === 0 ? null : pageCursors[page] || null;
	let rangeError = '';
	if (!range && fromDate && toDate) {
		rangeError = fromDate > toDate ? 'The From date must be on or before the To date.' : 'Enter valid dates to load feedback.';
	}

	useEffect(() => {
		setPage(0);
		setPageCursors([]);
		setFeedbackRows([]);
		setSelectedFeedback(null);
	}, [fromDate, toDate]);

	useEffect(() => {
		if (!range) {
			setTotalCount(null);
			return undefined;
		}

		let active = true;
		setCountLoading(true);
		countRecommendationFeedback(range)
			.then((count) => {
				if (active) setTotalCount(count);
			})
			.catch(() => {
				if (active) setTotalCount(null);
			})
			.finally(() => {
				if (active) setCountLoading(false);
			});

		return () => {
			active = false;
		};
	}, [range, refreshToken]);

	useEffect(() => {
		if (!range || (page > 0 && !pageCursor)) return undefined;
		const currentRequestId = requestId.current + 1;
		requestId.current = currentRequestId;
		let active = true;
		setLoading(true);
		setError('');

		fetchRecommendationFeedbackPage({ ...range, cursor: pageCursor })
			.then(async ({ documents, nextCursor }) => {
				const profiles = await fetchRecommendationFeedbackParticipants(
					documents.map((document) => document.data().uid),
				);
				if (!active || currentRequestId !== requestId.current) return;
				setFeedbackRows(documents.map((document) => formatParticipant(getFeedbackDate(document), profiles)));
				setPageCursors((previousCursors) => {
					const nextCursors = [...previousCursors];
					nextCursors[page + 1] = nextCursor;
					return nextCursors;
				});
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
	}, [page, pageCursor, range, refreshToken]);

	const downloadCsv = useCallback(async () => {
		if (!range) return;
		setCsvLoading(true);
		setCsvError('');
		try {
			const documents = await fetchAllRecommendationFeedback(range);
			const profiles = await fetchRecommendationFeedbackParticipants(
				documents.map((document) => document.data().uid),
			);
			const blob = new Blob([buildCsv(documents, profiles)], { type: 'text/csv;charset=utf-8' });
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

	const hasNextPage = Boolean(pageCursors[page + 1]);
	const showEmptyState = !loading && !error && feedbackRows.length === 0;

	return (
		<div className="mx-auto max-w-[1500px] px-5 py-8">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<h1 className="text-[28px] font-bold leading-9 text-[#053254]">Recommendation feedback</h1>
					<p className="mt-1 text-[16px] leading-6 text-[#44546A]">
						Review feedback submitted about AI-generated goal plans.
					</p>
				</div>
				<button
					type="button"
					onClick={downloadCsv}
					disabled={!range || csvLoading}
					className="min-h-[44px] rounded-[10px] bg-[#053254] px-5 text-[16px] font-bold text-white hover:bg-[#053254CC] disabled:cursor-not-allowed disabled:opacity-60"
				>
					{csvLoading ? 'Preparing CSV…' : 'Download CSV'}
				</button>
			</div>

			<section className="mt-6 rounded-xl border border-[#D3D3D3] bg-white p-5 shadow-sm" aria-label="Feedback filters">
				<div className="flex flex-wrap items-end gap-4">
						<label htmlFor="feedback-from-date" className="flex flex-col gap-1 text-[15px] font-bold text-[#053254]">
						From
						<input
								id="feedback-from-date"
							type="date"
							value={fromDate}
							onChange={(event) => setFromDate(event.target.value)}
							className="min-h-[42px] rounded-lg border border-[#AAB7C4] px-3 font-normal text-[#111827]"
						/>
					</label>
						<label htmlFor="feedback-to-date" className="flex flex-col gap-1 text-[15px] font-bold text-[#053254]">
						To
						<input
								id="feedback-to-date"
							type="date"
							value={toDate}
							onChange={(event) => setToDate(event.target.value)}
							className="min-h-[42px] rounded-lg border border-[#AAB7C4] px-3 font-normal text-[#111827]"
						/>
					</label>
					<div className="pb-2 text-[15px] text-[#44546A]">
						{getCountLabel(countLoading, totalCount)}
					</div>
				</div>
				{rangeError && <p className="mt-3 text-[15px] text-[#B3261E]">{rangeError}</p>}
			</section>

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

			{showEmptyState ? (
				<div className="mt-6 rounded-xl border border-dashed border-[#AAB7C4] bg-white p-10 text-center">
					<p className="text-[17px] font-bold text-[#053254]">No responses in this date range.</p>
					<p className="mt-1 text-[15px] text-[#44546A]">Try widening the From and To dates.</p>
				</div>
			) : (
				<div className="mt-6 overflow-x-auto rounded-xl border border-[#D3D3D3] bg-white shadow-sm">
					<table className="min-w-[1220px] w-full table-fixed text-left">
						<caption className="sr-only">Recommendation feedback responses</caption>
						<thead className="bg-[#ECF4FA] text-[13px] uppercase tracking-wide text-[#053254]">
							<tr>
								<th className="w-[155px] px-4 py-3 font-bold">Date and time</th>
								<th className="w-[180px] px-4 py-3 font-bold">Participant</th>
								<th className="w-[180px] px-4 py-3 font-bold">Goal</th>
								<th className="w-[100px] px-4 py-3 font-bold">Status</th>
								<th className="w-[75px] px-4 py-3 font-bold">Rating</th>
								<th className="w-[220px] px-4 py-3 font-bold">Prior recommendations</th>
								<th className="w-[220px] px-4 py-3 font-bold">Evaluation</th>
								<th className="w-[220px] px-4 py-3 font-bold">Other recommendations</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[#ECF4FA] text-[15px] text-[#111827]">
							{loading && (
								<tr>
									<td colSpan="8" className="px-4 py-8 text-center text-[#44546A]">
										Loading feedback…
									</td>
								</tr>
							)}
							{!loading &&
								feedbackRows.map((feedback) => (
									<tr
										key={feedback.id}
										role="button"
										tabIndex={0}
										onClick={() => setSelectedFeedback(feedback)}
										onKeyDown={(event) => {
											if (event.key === 'Enter' || event.key === ' ') {
												event.preventDefault();
												setSelectedFeedback(feedback);
											}
										}}
										className="cursor-pointer hover:bg-[#F7FBFE] focus:bg-[#F7FBFE] focus:outline focus:outline-2 focus:outline-[#1665c0]"
									>
										<td className="px-4 py-3 align-top text-[14px] text-[#44546A]">{feedback.createdDate}</td>
										<td className="truncate px-4 py-3 align-top font-bold" title={feedback.participant}>
											{feedback.participant}
										</td>
										<td className="truncate px-4 py-3 align-top" title={feedback.goal}>
											{feedback.goal || '—'}
										</td>
										<td className="px-4 py-3 align-top capitalize">{feedback.status || '—'}</td>
										<td className="px-4 py-3 align-top">{feedback.rating ?? '—'}</td>
										<td className="truncate px-4 py-3 align-top" title={getAnswer(feedback, 'prior_recommendations')}>
											{getAnswer(feedback, 'prior_recommendations')}
										</td>
										<td className="truncate px-4 py-3 align-top" title={getAnswer(feedback, 'evaluation')}>
											{getAnswer(feedback, 'evaluation')}
										</td>
										<td className="truncate px-4 py-3 align-top" title={getAnswer(feedback, 'other_recommendations')}>
											{getAnswer(feedback, 'other_recommendations')}
										</td>
									</tr>
								))}
						</tbody>
					</table>
				</div>
			)}

			{!showEmptyState && (
				<div className="mt-4 flex items-center justify-between gap-4">
					<p className="text-[14px] text-[#44546A]">
						Page {page + 1} · {RECOMMENDATION_FEEDBACK_PAGE_SIZE} responses per page
					</p>
					<div className="flex gap-2">
						<button
							type="button"
							disabled={page === 0 || loading}
							onClick={() => setPage((currentPage) => currentPage - 1)}
							className="min-h-[42px] rounded-lg border border-[#053254] px-4 text-[15px] font-bold text-[#053254] hover:bg-[#ECF4FA] disabled:cursor-not-allowed disabled:opacity-40"
						>
							Previous
						</button>
						<button
							type="button"
							disabled={!hasNextPage || loading}
							onClick={() => setPage((currentPage) => currentPage + 1)}
							className="min-h-[42px] rounded-lg bg-[#053254] px-4 text-[15px] font-bold text-white hover:bg-[#053254CC] disabled:cursor-not-allowed disabled:opacity-40"
						>
							Next
						</button>
					</div>
				</div>
			)}

			{selectedFeedback && <FeedbackDetailsModal feedback={selectedFeedback} onClose={() => setSelectedFeedback(null)} />}
		</div>
	);
}

export default RecommendationFeedback;
