import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../firebase/AuthContext';
import RecommendationFeedbackMain from '../Layouts/Main/RecommendationFeedback';

function RecommendationFeedback() {
	const { currentUser } = useAuth();
	const navigate = useNavigate();

	useEffect(() => {
		if (currentUser && currentUser.uid === process.env.REACT_APP_ADMIN_UID) {
			navigate('/recommendationFeedback');
		} else {
			navigate('/');
		}
	}, [currentUser, navigate]);

	return (
		<div>
			<RecommendationFeedbackMain />
		</div>
	);
}

export default RecommendationFeedback;
