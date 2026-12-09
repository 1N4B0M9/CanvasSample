import {
	addDoc,
	collection,
	getDocs,
	limit,
	query,
	serverTimestamp,
	where,
} from 'firebase/firestore';
import { db } from './firebase';

export const RECOMMENDATION_FEEDBACK_COLLECTION = 'recommendationFeedback';

const feedbackCollection = collection(db, RECOMMENDATION_FEEDBACK_COLLECTION);
const submittedFeedbackStatusCache = new Map();
const submittedFeedbackStatusRequests = new Map();

const getFeedbackStatusCacheKey = (uid, planId) => JSON.stringify([uid, planId]);

export function getCachedRecommendationFeedbackStatus(uid, planId) {
	if (!uid || !planId) return undefined;
	const key = getFeedbackStatusCacheKey(uid, planId);
	return submittedFeedbackStatusCache.has(key) ? submittedFeedbackStatusCache.get(key) : undefined;
}

const normalizeAnswers = (answers = {}) => {
	const certaintyReasons = Array.isArray(answers.certainty_reasons) ? answers.certainty_reasons : [];
	const otherText = answers.certainty_reasons_other;

	return {
		prior_knowledge: answers.prior_knowledge || null,
		certainty: answers.certainty || null,
		verification_effort: answers.verification_effort || null,
		intent_to_try: answers.intent_to_try || null,
		certainty_reasons: certaintyReasons,
		certainty_reasons_other:
			certaintyReasons.includes('other') && typeof otherText === 'string' ? otherText.slice(0, 500) : '',
	};
};

export async function hasSubmittedRecommendationFeedback(uid, planId) {
	const cacheKey = getFeedbackStatusCacheKey(uid, planId);
	if (submittedFeedbackStatusCache.has(cacheKey)) {
		return submittedFeedbackStatusCache.get(cacheKey);
	}
	if (submittedFeedbackStatusRequests.has(cacheKey)) {
		return submittedFeedbackStatusRequests.get(cacheKey);
	}

	const feedbackQuery = query(
		feedbackCollection,
		where('uid', '==', uid),
		where('planId', '==', planId),
		where('status', '==', 'submitted'),
		limit(1),
	);
	const statusRequest = getDocs(feedbackQuery)
		.then((snapshot) => {
			const submitted = !snapshot.empty;
			const resolvedStatus = submitted || submittedFeedbackStatusCache.get(cacheKey) === true;
			submittedFeedbackStatusCache.set(cacheKey, resolvedStatus);
			return resolvedStatus;
		})
		.finally(() => {
			submittedFeedbackStatusRequests.delete(cacheKey);
		});
	submittedFeedbackStatusRequests.set(cacheKey, statusRequest);
	return statusRequest;
}

export async function prefetchRecommendationFeedbackStatuses(uid, planIds = []) {
	if (!uid) return {};
	const uniquePlanIds = [...new Set(planIds.filter(Boolean))];
	const entries = await Promise.all(
		uniquePlanIds.map(async (planId) => [
			planId,
			await hasSubmittedRecommendationFeedback(uid, planId),
		]),
	);
	return Object.fromEntries(entries);
}

export async function createRecommendationFeedback(feedback) {
	const feedbackData = {
		...feedback,
		answers: normalizeAnswers(feedback.answers),
		createdAt: serverTimestamp(),
	};
	delete feedbackData.rating;
	const documentReference = await addDoc(feedbackCollection, feedbackData);
	if (feedbackData.status === 'submitted' && feedbackData.uid && feedbackData.planId) {
		submittedFeedbackStatusCache.set(
			getFeedbackStatusCacheKey(feedbackData.uid, feedbackData.planId),
			true,
		);
	}
	return documentReference.id;
}
