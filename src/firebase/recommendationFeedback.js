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
	const documentReference = await addDoc(feedbackCollection, {
		...feedback,
		createdAt: serverTimestamp(),
	});
	return documentReference.id;
}
