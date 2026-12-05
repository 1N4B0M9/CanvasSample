import {
	collection,
	documentId,
	getDocs,
	orderBy,
	query,
	Timestamp,
	where,
} from 'firebase/firestore';
import { db } from './firebase';

const feedbackCollection = collection(db, 'recommendationFeedback');

function feedbackRangeConstraints(from, to) {
	return [
		where('createdAt', '>=', Timestamp.fromDate(from)),
		where('createdAt', '<', Timestamp.fromDate(to)),
	];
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
