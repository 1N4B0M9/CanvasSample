import {
	collection,
	documentId,
	getCountFromServer,
	getDocs,
	limit,
	orderBy,
	query,
	startAfter,
	Timestamp,
	where,
} from 'firebase/firestore';
import { db } from './firebase';

export const RECOMMENDATION_FEEDBACK_PAGE_SIZE = 25;

const feedbackCollection = collection(db, 'recommendationFeedback');

function feedbackRangeConstraints(from, to) {
	return [
		where('createdAt', '>=', Timestamp.fromDate(from)),
		where('createdAt', '<', Timestamp.fromDate(to)),
	];
}

export async function fetchRecommendationFeedbackPage({ from, to, cursor = null }) {
	const constraints = [...feedbackRangeConstraints(from, to), orderBy('createdAt', 'desc')];
	if (cursor) constraints.push(startAfter(cursor));
	const feedbackQuery = query(...[feedbackCollection, ...constraints, limit(RECOMMENDATION_FEEDBACK_PAGE_SIZE + 1)]);
	const snapshot = await getDocs(feedbackQuery);
	const documents = snapshot.docs.slice(0, RECOMMENDATION_FEEDBACK_PAGE_SIZE);

	return {
		documents,
		nextCursor: snapshot.docs.length > RECOMMENDATION_FEEDBACK_PAGE_SIZE ? documents[documents.length - 1] : null,
	};
}

export async function countRecommendationFeedback({ from, to }) {
	const countQuery = query(feedbackCollection, ...feedbackRangeConstraints(from, to));
	const snapshot = await getCountFromServer(countQuery);
	return snapshot.data().count;
}

export async function fetchAllRecommendationFeedback({ from, to }) {
	const feedbackQuery = query(feedbackCollection, ...feedbackRangeConstraints(from, to), orderBy('createdAt', 'desc'));
	const snapshot = await getDocs(feedbackQuery);
	return snapshot.docs;
}

export async function fetchRecommendationFeedbackParticipants(uids) {
	const uniqueUids = [...new Set(uids.filter(Boolean))];
	const profiles = {};
	const userQueries = [];

	for (let index = 0; index < uniqueUids.length; index += 30) {
		const uidChunk = uniqueUids.slice(index, index + 30);
		userQueries.push(query(collection(db, 'users'), where(documentId(), 'in', uidChunk)));
	}

	const snapshots = await Promise.all(userQueries.map((usersQuery) => getDocs(usersQuery)));
	snapshots.forEach((snapshot) => {
		snapshot.forEach((userDocument) => {
			profiles[userDocument.id] = userDocument.data();
		});
	});

	return profiles;
}
