-- Custom SQL migration file, put your code below! --
UPDATE community SET time_zone = COALESCE((SELECT m.planning_zone FROM meetup m WHERE m.community_id = community.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1), 'UTC');
