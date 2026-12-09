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
	const feedbackQuery = query(
		feedbackCollection,
		where('uid', '==', uid),
		where('planId', '==', planId),
		where('status', '==', 'submitted'),
		limit(1),
	);
	const snapshot = await getDocs(feedbackQuery);
	return !snapshot.empty;
}

export async function createRecommendationFeedback(feedback) {
	const feedbackData = {
		...feedback,
		answers: normalizeAnswers(feedback.answers),
		createdAt: serverTimestamp(),
	};
	delete feedbackData.rating;
	const documentReference = await addDoc(feedbackCollection, feedbackData);
	return documentReference.id;
}
